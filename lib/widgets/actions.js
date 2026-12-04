// Widget actions: the few things a widget's service can be asked to do (pause ad blocking, pause all downloads, …).
// The assistant offers them, and nothing runs until a signed-in admin approves the exact action on screen.
//
// A type declares them as `actions: { <id>: { label, params?, describe(args), run(ctx, args) } }`:
//   label      short name, "Pause blocking"
//   params     optional list of whole-number inputs: [{ key, label, min, max }]; every one may be left out
//   describe   what will happen, in words, from the checked args: "Pause ad blocking for 5 minutes"
//   run        does it with the widget's own client and login (the same ctx as fetch), returns a short result line
// Args are checked here (whole numbers within min..max, unknown keys dropped), never trusted as the model sent them.

export const MINUTES = { key: 'minutes', label: 'For how many minutes; leave out to pause until resumed', min: 1, max: 1440 };

const isStr = (v) => typeof v === 'string' && v.trim() !== '';

export function checkActions(actions) {
  if (actions === undefined) return;
  if (!actions || typeof actions !== 'object') throw new Error('actions must be an object');
  for (const [id, a] of Object.entries(actions)) {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`bad action id "${id}"`);
    if (!a || !isStr(a.label) || typeof a.run !== 'function' || typeof a.describe !== 'function') throw new Error(`action "${id}" needs label, describe and run`);
    for (const p of a.params || []) {
      if (!p || !/^[a-z][a-zA-Z0-9]*$/.test(p.key || '') || !isStr(p.label) || !Number.isInteger(p.min) || !Number.isInteger(p.max) || p.min > p.max) {
        throw new Error(`action "${id}" has a bad param`);
      }
    }
  }
}

/** The args as the action will get them, or an Error saying what's wrong. */
export function cleanArgs(action, raw) {
  const args = {};
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  for (const p of action.params || []) {
    const v = src[p.key];
    if (v === undefined || v === null || v === '') continue;
    const n = typeof v === 'string' ? Number(v) : v;
    if (!Number.isInteger(n) || n < p.min || n > p.max) return new Error(`${p.key} must be a whole number from ${p.min} to ${p.max}`);
    args[p.key] = n;
  }
  return args;
}

/** What the assistant is told about a widget's actions. */
export function actionList(type) {
  return Object.entries(type?.actions || {}).map(([id, a]) => ({
    id, label: a.label, ...(a.params?.length ? { params: a.params.map((p) => ({ name: p.key, about: p.label, min: p.min, max: p.max })) } : {}),
  }));
}

/** What the wall display's buttons need: the label, and whether it can be for a number of minutes. */
export function wallActions(type) {
  return Object.entries(type?.actions || {}).map(([id, a]) => ({ id, label: a.label, ...((a.params || []).some((p) => p.key === 'minutes') ? { minutes: true } : {}) }));
}

const forMinutes = (m) => (m ? ` for ${m} minute${m === 1 ? '' : 's'}` : '');

/** The usual pair: pause (optionally for some minutes) and resume. `pause(ctx, minutes)` and `resume(ctx)` do the work. */
export function pauseResume({ what, pause, resume, timed = true }) {
  return {
    pause: {
      label: `Pause ${what}`,
      params: timed ? [MINUTES] : [],
      describe: ({ minutes }) => `Pause ${what}${forMinutes(minutes)}${timed && !minutes ? ' (until resumed)' : ''}`,
      run: async (ctx, { minutes }) => { await pause(ctx, minutes); return `Paused ${what}${forMinutes(minutes)}.`; },
    },
    resume: {
      label: `Resume ${what}`,
      describe: () => `Resume ${what}`,
      run: async (ctx) => { await resume(ctx); return `Resumed ${what}.`; },
    },
  };
}
