// Credential-free validation. Never initializes the real application/bootstrap directories.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readdir,
  copyFile,
  writeFile,
  readFile,
  realpath,
  rm,
} from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lambdaPaths } from './session-safety.mjs';
import { projectOutput, outputArguments } from './project-output.mjs';

// Keep Linux go-plugin socket paths short; leave configuration/data/evidence in scratch.
export async function withProviderTemporaryDirectory(
  root,
  scratch,
  action,
  platform = process.platform,
) {
  if (platform !== 'linux')
    return action({ TMP: scratch, TEMP: scratch, TMPDIR: scratch });
  const parent = path.join(await realpath(root), '.local');
  await mkdir(parent, { recursive: true });
  assert.equal(
    await realpath(parent),
    parent,
    'Project temporary directory must not be redirected',
  );
  const temporary = await mkdtemp(path.join(parent, 'tf-'));
  try {
    return await action({ TMP: temporary, TEMP: temporary, TMPDIR: temporary });
  } finally {
    // mkdtemp created this exact absolute child; never clean the parent or a sibling.
    assert.equal(path.dirname(temporary), parent);
    await rm(temporary, { recursive: true, force: true });
  }
}

async function main() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const base = await projectOutput(
    root,
    outputArguments(process.argv.slice(2), '.local/verification/terraform'),
  );
  const scratch = await mkdtemp(path.join(base, 'validation-'));
  await writeFile(path.join(scratch, 'empty-config'), '');
  await writeFile(
    path.join(scratch, 'terraform.rc'),
    'disable_checkpoint = true\nprovider_installation { direct {} }\n',
  );
  await withProviderTemporaryDirectory(
    root,
    scratch,
    async (temporaryEnvironment) => {
      const env = Object.fromEntries(
        Object.entries(process.env).filter(([key]) =>
          /^(PATH|SystemRoot|WINDIR|COMSPEC|PATHEXT)$/i.test(key),
        ),
      );
      Object.assign(env, {
        HOME: scratch,
        USERPROFILE: scratch,
        ...temporaryEnvironment,
        AWS_CONFIG_FILE: path.join(scratch, 'empty-config'),
        AWS_SHARED_CREDENTIALS_FILE: path.join(scratch, 'empty-config'),
        AWS_EC2_METADATA_DISABLED: 'true',
        AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'true',
        TF_CLI_CONFIG_FILE: path.join(scratch, 'terraform.rc'),
        CHECKPOINT_DISABLE: '1',
        TF_INPUT: '0',
        TF_IN_AUTOMATION: '1',
      });
      function run(args, data) {
        return execFileSync('terraform', args, {
          cwd: root,
          env: { ...env, ...(data ? { TF_DATA_DIR: data } : {}) },
          windowsHide: true,
          timeout: 300000,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      }
      assert.equal(
        JSON.parse(run(['version', '-json'])).terraform_version,
        '1.16.3',
        'Use Terraform 1.16.3',
      );
      for (const member of lambdaPaths) {
        const destination = path.join(scratch, member);
        await mkdir(path.dirname(destination), { recursive: true });
        await copyFile(path.join(root, member), destination);
      }
      for (const name of ['aws', 'bootstrap']) {
        const original = path.join(root, 'infra', name);
        const destination = path.join(scratch, 'infra', name);
        await mkdir(destination, { recursive: true });
        for (const file of await readdir(original))
          if (
            file.endsWith('.tf') ||
            file === '.terraform.lock.hcl' ||
            file === 'callback.js'
          )
            await copyFile(
              path.join(original, file),
              path.join(destination, file),
            );
        console.log(
          run([`-chdir=${original}`, 'fmt', '-check', '-diff', '-recursive']),
        );
        const data = path.join(scratch, name + '-data');
        console.log(
          run(
            [
              `-chdir=${destination}`,
              'init',
              '-backend=false',
              '-input=false',
              '-lockfile=readonly',
            ],
            data,
          ),
        );
        console.log(
          run([`-chdir=${destination}`, 'validate', '-no-color'], data),
        );
        if (name === 'bootstrap') {
          await mkdir(path.join(destination, 'tests'));
          await copyFile(
            path.join(original, 'tests/support-policy.tftest.hcl'),
            path.join(destination, 'tests/support-policy.tftest.hcl'),
          );
          console.log(
            run([`-chdir=${destination}`, 'test', '-no-color'], data),
          );
        }
      }
      console.log(
        'PASS both Terraform roots: backend disabled, locked providers, no AWS authentication.',
      );

      // Exercise a real native saved plan on two different absolute checkout paths.
      // terraform_data is built in; this fixture creates only disposable local state.
      const fixture = `terraform { required_version = "= 1.16.3" }
locals { packages = ${JSON.stringify(lambdaPaths.map((p) => '../../' + p))} }
resource "terraform_data" "packages" {
  input = [for p in local.packages : { filename = p, sha256 = filebase64sha256(p) }]
}
`;
      for (const runner of ['runner-a', 'runner-b']) {
        const destination = path.join(scratch, runner, 'infra/aws');
        await mkdir(destination, { recursive: true });
        await writeFile(path.join(destination, 'main.tf'), fixture);
        for (const member of lambdaPaths) {
          const file = path.join(scratch, runner, member);
          await mkdir(path.dirname(file), { recursive: true });
          await copyFile(path.join(root, member), file);
        }
        run([
          `-chdir=${destination}`,
          'init',
          '-backend=false',
          '-input=false',
        ]);
      }
      const first = path.join(scratch, 'runner-a/infra/aws');
      const second = path.join(scratch, 'runner-b/infra/aws');
      run([`-chdir=${first}`, 'plan', '-input=false', '-out=saved.tfplan']);
      await copyFile(
        path.join(first, 'saved.tfplan'),
        path.join(second, 'saved.tfplan'),
      );
      const saved = JSON.parse(
        run([`-chdir=${second}`, 'show', '-json', 'saved.tfplan']),
      );
      for (const row of saved.planned_values.root_module.resources[0].values
        .input) {
        const bytes = await readFile(path.resolve(second, row.filename));
        assert.equal(
          createHash('sha256').update(bytes).digest('base64'),
          row.sha256,
          'Saved plan package path/bytes changed on another runner',
        );
      }
      run([`-chdir=${second}`, 'apply', '-input=false', 'saved.tfplan']);
      assert.throws(
        () =>
          run([`-chdir=${second}`, 'apply', '-input=false', 'saved.tfplan']),
        (error) => /Saved plan is stale/.test(String(error.stderr)),
        'Terraform must reject a stale saved plan',
      );
      console.log(
        'PASS native saved-plan relocation: five package paths resolve on a second runner; stale replay rejected.',
      );
    },
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await main();
