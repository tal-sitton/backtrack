// Tiny observable state. Subscribers receive the full state after every set().
//
// Convention: state is treated as immutable at the top level. Code that mutates a
// photo object in place (e.g. photo.gps = ...) or the prov instance must follow up with
// state.set({ photos: [...photos] }) (or set({ prov })) so subscribers re-render.
export function createState(initial) {
  let state = { ...initial };
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      for (const fn of [...subs]) fn(state);
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}
