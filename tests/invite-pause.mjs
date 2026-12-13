/** Hold the next matching INSERT after its auth before-hook, then resume its real SQL. */
export function pauseInsert(database, target, matches) {
  const original = database.insert;
  let release;
  let reached;
  const waiting = new Promise((resolve) => {
    reached = resolve;
  });
  const continuation = new Promise((resolve) => {
    release = resolve;
  });
  let held = false;
  database.insert = function (table, ...rest) {
    const builder = original.call(this, table, ...rest);
    if (table !== target) return builder;
    const values = builder.values;
    builder.values = function (input, ...args) {
      const query = values.call(this, input, ...args);
      if (!held && matches(input)) {
        held = true;
        const then = query.then.bind(query);
        // biome-ignore lint/suspicious/noThenProperty: deterministic SQL interleaving fixture
        query.then = (resolve, reject) => {
          reached();
          return continuation.then(() => then(resolve, reject));
        };
      }
      return query;
    };
    return builder;
  };
  return {
    waiting,
    resume: () => release(),
    restore: () => {
      database.insert = original;
    },
  };
}
