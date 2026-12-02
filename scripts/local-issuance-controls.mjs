import assert from 'node:assert/strict';
import { localEndpoint, localRequest } from './localstack-client.mjs';
const endpoint = localEndpoint('http://127.0.0.1:4566');
export async function localControl(service, path, body) {
  return JSON.parse(
    await localRequest(endpoint, {
      service,
      path,
      ...(body ? { method: 'PUT', body: JSON.stringify(body) } : {}),
    }),
  );
}
export async function pauseLocalSchedule(out) {
  assert.equal(out.schedule_name, 'eventsphere-local-publish');
  assert.equal(out.schedule_group_name, 'eventsphere-local-issuance');
  const path = `/schedules/${out.schedule_name}?groupName=${out.schedule_group_name}`;
  const original = await localControl('scheduler', path);
  assert.equal(
    original.Target.Arn,
    'arn:aws:lambda:us-east-1:000000000000:function:eventsphere-local-reservation-publisher',
  );
  const input = Object.fromEntries(
    [
      'Name',
      'GroupName',
      'ScheduleExpression',
      'ScheduleExpressionTimezone',
      'StartDate',
      'EndDate',
      'Description',
      'FlexibleTimeWindow',
      'State',
      'Target',
      'KmsKeyArn',
      'ActionAfterCompletion',
    ]
      .filter((k) => original[k] !== undefined)
      .map((k) => [k, original[k]]),
  );
  input.Name = out.schedule_name;
  input.GroupName = out.schedule_group_name;
  const putPath = `/schedules/${out.schedule_name}`;
  if (original.State === 'ENABLED')
    await localControl('scheduler', putPath, { ...input, State: 'DISABLED' });
  // Allow an already-started bounded publisher invocation to finish.
  if (original.State === 'ENABLED')
    await new Promise((r) => setTimeout(r, 16000));
  return async () => {
    await localControl('scheduler', putPath, input);
    assert.equal((await localControl('scheduler', path)).State, original.State);
  };
}
export async function setLocalMapping(out, enabled) {
  assert(/^[a-f0-9-]{36}$/.test(out.ticket_mapping_id));
  const path = '/2015-03-31/event-source-mappings/' + out.ticket_mapping_id;
  const original = await localControl('lambda', path);
  assert.equal(original.EventSourceArn, out.source_queue_arn);
  assert.equal(
    original.FunctionArn,
    'arn:aws:lambda:us-east-1:000000000000:function:eventsphere-local-ticketing',
  );
  await localControl('lambda', path, { Enabled: enabled });
  const end = Date.now() + 30000;
  while (Date.now() < end) {
    if (
      (await localControl('lambda', path)).State ===
      (enabled ? 'Enabled' : 'Disabled')
    )
      return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw Error('Owned mapping did not reach requested state');
}
