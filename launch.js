#!/usr/bin/env node
require('./speedrun').main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
