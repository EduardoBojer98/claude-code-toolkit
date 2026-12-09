const fs = require('fs');
const FILE = process.env.NOTES_FILE || 'notes.json';
function load() { return fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : []; }
function addNote(t) { const n = load(); n.push(t); fs.writeFileSync(FILE, JSON.stringify(n)); }
function listNotes() { return load(); }
module.exports = { addNote, listNotes };
