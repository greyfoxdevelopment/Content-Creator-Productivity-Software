'use strict';
// Reads the text out of a linked script for the teleprompter. Files are only ever read.
const fs = require('fs');
const path = require('path');

const READABLE = ['.txt', '.md', '.markdown', '.fountain', '.docx', '.pdf', '.rtf', '.fdx', '.odt'];
const MAX = 15 * 1024 * 1024;

const entities = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const markdown = (s) => s.replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|\*|`|~~)/g, '');
function rtf(s) {
  return s.replace(/\{\\(fonttbl|colortbl|stylesheet|info|pict|\*)(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/g, '')
    .replace(/\\par[d]?\b ?|\\line\b ?/g, '\n').replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u(-?\d+) ?\??/g, (_, n) => String.fromCharCode((Number(n) + 65536) % 65536))
    .replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '');
}

async function pdf(file) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i += 1) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(content.items.map((x) => x.str + (x.hasEOL ? '\n' : '')).join(''));
  }
  await task.destroy();
  return pages.join('\n\n');
}

async function readScript(file) {
  const ext = path.extname(file).toLowerCase();
  if (!path.isAbsolute(file) || !READABLE.includes(ext)) throw new Error(`The teleprompter reads ${READABLE.join(', ')} files.`);
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > MAX) throw new Error('That file is too large or is not a file.');
  let text;
  if (ext === '.docx') text = (await require('mammoth').extractRawText({ path: file })).value;
  else if (ext === '.pdf') text = await pdf(file);
  else if (ext === '.odt') {
    const zip = await require('jszip').loadAsync(fs.readFileSync(file));
    const xml = await zip.file('content.xml').async('string');
    text = entities(xml.replace(/<\/text:(p|h)>/g, '\n').replace(/<[^>]+>/g, ''));
  } else {
    text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    if (ext === '.rtf') text = rtf(text);
    if (ext === '.fdx') text = entities(text.replace(/<\/Paragraph>/g, '\n').replace(/<[^>]+>/g, ''));
    if (ext === '.md' || ext === '.markdown') text = markdown(text);
  }
  text = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('No readable text was found (scanned PDFs are images and cannot be read).');
  return text;
}
module.exports = { readScript, READABLE };
