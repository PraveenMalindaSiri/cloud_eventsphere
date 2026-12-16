import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, realpath } from 'node:fs/promises';
import {
  awsAddresses,
  expectedName,
  targetConfig,
  projectProfile,
} from './aws-safety.mjs';

export const lambdaPaths = [
  'services/catalogue/dist/lambda/function.zip',
  'services/reservation/dist/lambda/function.zip',
  'services/reservation/dist/publisher/function.zip',
  'services/ticketing/dist/lambda/function.zip',
  'support/attendee-registration/dist/lambda/function.zip',
];
export function validateWorkingState(state, origin, target) {
  assert(
    state.version === 4 && state.lineage === origin.lineage,
    'Working state lineage differs; restore the latest genuine state and origin metadata.',
  );
  assert(
    Number.isSafeInteger(state.serial) && state.serial >= origin.minimumSerial,
    'Working state serial rolled back.',
  );
  assert(Array.isArray(state.resources), 'Invalid working state');
  for (const r of state.resources) {
    const address = `${r.type}.${r.name}`;
    assert(
      !r.module && r.mode === 'managed' && awsAddresses.has(address),
      'Foreign resource in application state',
    );
    assert.equal(r.provider, 'provider["registry.terraform.io/hashicorp/aws"]');
    assert(
      r.instances.length === 1 &&
        r.instances[0].index_key === undefined &&
        !r.instances[0].deposed,
      'Indexed/deposed state requires manual inspection',
    );
    const a = r.instances[0].attributes;
    assert(
      typeof a?.id === 'string' && a.id.length,
      'Resource identity missing',
    );
    const expected = expectedName({ ...r, address }, target);
    if (expected)
      assert.equal(
        a[expected[0]],
        expected[1],
        'State belongs to a different project',
      );
    if (a.tags_all?.Project) assert.equal(a.tags_all.Project, target.prefix);
    for (const value of Object.values(a)) {
      if (typeof value !== 'string' || !value.startsWith('arn:aws:')) continue;
      const arn = /^arn:aws:([^:]+):([^:]*):([^:]*):(.+)$/.exec(value);
      assert(
        arn && (!arn[2] || arn[2] === target.region),
        'Foreign state ARN region',
      );
      if (arn[1] === 's3')
        assert.equal(
          arn[4],
          `${target.prefix}-${target.accountId}-${target.region}-web`,
        );
      else if (arn[1] !== 'apigateway')
        assert.equal(arn[3], target.accountId, 'Foreign state ARN account');
    }
  }
  if (state.outputs?.account_id)
    assert.equal(state.outputs.account_id.value, target.accountId);
  if (state.outputs?.region)
    assert.equal(state.outputs.region.value, target.region);
  if (state.outputs?.prefix)
    assert.equal(state.outputs.prefix.value, target.prefix);
  return state;
}
export async function operatorConfiguration(root) {
  root = await realpath(root);
  async function direct(member) {
    const file = path.join(root, member);
    assert.equal(
      await realpath(file),
      file,
      'Private path must not be redirected outside the project',
    );
    return file;
  }
  const json = async (member) =>
    JSON.parse(await readFile(await direct(member), 'utf8'));
  const target = targetConfig(await json('.local/aws/target.json'));
  const credentials = await direct('.local/aws/credentials');
  const config = await direct('.local/aws/config');
  projectProfile(
    await readFile(credentials, 'utf8'),
    await readFile(config, 'utf8'),
    target,
  );
  const origin = await json('.local/aws/application/origin.json');
  const stateFile = await direct('.local/aws/application/terraform.tfstate');
  const state = validateWorkingState(
    await json('.local/aws/application/terraform.tfstate'),
    origin,
    target,
  );
  const data = path.join(root, '.local/aws/application/terraform-data');
  try {
    await direct('.local/aws/application/terraform-data');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  try {
    const metadata = JSON.parse(
      await readFile(
        await direct('.local/aws/application/terraform-data/terraform.tfstate'),
        'utf8',
      ),
    );
    assert(
      metadata.backend?.type === 'local' &&
        metadata.backend.config.path === stateFile,
      'Unexpected initialized backend; preserve metadata and inspect it, never migrate automatically.',
    );
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return { root, target, origin, state, stateFile, data, credentials, config };
}
