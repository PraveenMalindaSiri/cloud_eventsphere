import assert from 'node:assert/strict';
export const pilotUsers = [
  ['attendee-a', 'attendee'],
  ['attendee-b', 'attendee'],
  ['organiser', 'organiser'],
  ['organiser-b', 'organiser'],
  ['venue-staff', 'venue-staff'],
];
export function validatePilotPasswords(input) {
  assert(
    input && typeof input === 'object' && !Array.isArray(input),
    'Supply private users.json',
  );
  assert.deepEqual(
    Object.keys(input).sort(),
    pilotUsers.map(([name]) => name).sort(),
    'Supply exactly the five synthetic usernames in private users.json',
  );
  for (const [name] of pilotUsers)
    assert(
      typeof input[name] === 'string' &&
        input[name].length >= 14 &&
        input[name].length <= 128 &&
        /[A-Z]/.test(input[name]) &&
        /[a-z]/.test(input[name]) &&
        /[0-9]/.test(input[name]) &&
        /[^A-Za-z0-9\s]/.test(input[name]) &&
        !/\s/.test(input[name]) &&
        !/^(ENTER|REPLACE|CHOOSE)/i.test(input[name]),
      'Set usable passwords privately; never put them in arguments/history',
    );
  return input;
}
