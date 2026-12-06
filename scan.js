#!/usr/bin/env node
const iris = require('./node/iris');

if (process.argv.length !== 3) {
  console.error('usage: node scan.js <email-file>');
  process.exit(1);
}
console.log(iris.report(iris.scanner().scan(iris.readEmail(process.argv[2]))));
