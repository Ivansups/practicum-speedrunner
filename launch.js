#!/usr/bin/env node
// A sprint launch must never turn into a standalone submission.
if (process.argv.length > 2) {
  console.error('Для прохождения спринта используйте npm start без параметров.');
  process.exitCode = 1;
} else {
  require('./speedrun').run().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
