#!/usr/bin/env node
const { addNote, listNotes } = require('./src/store');
const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'add') addNote(rest.join(' '));
else if (cmd === 'list') listNotes().forEach((n, i) => console.log(`${i + 1}. ${n}`));
else console.log('usage: cli.js add <text> | list');
