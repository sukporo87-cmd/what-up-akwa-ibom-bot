// ============================================================
// FILE: src/utils/email-html.js
// Dec 10, 2026: formatted emails from the Messaging dashboard.
//
//   prepare(html)   what an admin wrote -> a safe fragment for an email:
//                   only formatting tags and attributes are kept; scripts,
//                   forms, frames, event handlers and javascript: links go.
//                   Plain tags get the house styles inline (email apps
//                   ignore <style> blocks).
//   toText(html)    the same message as chat text, for WhatsApp, Telegram,
//                   the plain part of the email and the web-play lobby copy:
//                   bold stays *bold*, links show their address.
//   fromText(text)  chat text -> HTML, when formatting is turned on for a
//                   message that was typed plain.
//
// No packages: a small allow-list over a tag tokeniser.
// ============================================================
'use strict';

const PURPLE = '#6d28d9';

// tag -> attributes kept on it
const ALLOWED = {
    p: [], br: [], div: [], span: [],
    strong: [], b: [], em: [], i: [], u: [], s: [], small: [], sup: [], sub: [],
    h1: [], h2: [], h3: [], h4: [],
    ul: [], ol: [], li: [],
    blockquote: [], hr: [], pre: [], code: [],
    a: ['href', 'title', 'class'],
    img: ['src', 'alt', 'width', 'height'],
    table: ['width', 'cellpadding', 'cellspacing', 'border'], thead: [], tbody: [], tr: [],
    td: ['colspan', 'rowspan', 'width'], th: ['colspan', 'rowspan', 'width'],
    center: []
};
const VOID = new Set(['br', 'hr', 'img']);
// Removed together with everything inside them.
const DROP_WITH_CONTENT = ['script', 'style', 'iframe', 'object', 'embed', 'head', 'title', 'noscript',
    'template', 'svg', 'math', 'form', 'textarea', 'select', 'button', 'frameset', 'frame', 'applet', 'xml'];

// CSS properties an admin may set inline. Anything else is dropped.
const STYLE_PROPS = new Set(['color', 'background-color', 'background', 'font-size', 'font-weight', 'font-style',
    'font-family', 'text-align', 'text-decoration', 'line-height', 'letter-spacing', 'padding', 'padding-top',
    'padding-bottom', 'padding-left', 'padding-right', 'margin', 'margin-top', 'margin-bottom', 'margin-left',
    'margin-right', 'border', 'border-top', 'border-bottom', 'border-left', 'border-right', 'border-radius',
    'border-color', 'display', 'width', 'max-width', 'height', 'vertical-align']);

const escText = (s) => String(s).replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]{1,31}|#\d{1,7}|#x[0-9a-fA-F]{1,6});)/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function decodeEntities(s) {
    return String(s)
        .replace(/&#x([0-9a-f]+);?/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch (e) { return ''; } })
        .replace(/&#(\d+);?/g, (_, d) => { try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return ''; } })
        .replace(/&nbsp;/gi, ' ').replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&#39;/g, "'")
        .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
}

/** A link or image address that is safe in an email, or null. */
function safeUrl(value, { image = false } = {}) {
    const v = decodeEntities(value).replace(/[\u0000- \u007f-\u009f]/g, '');
    if (image) return /^https:\/\//i.test(v) ? v : null;
    return /^(https?:\/\/|mailto:|tel:)/i.test(v) ? v : null;
}

function safeStyle(value) {
    const out = [];
    for (const decl of decodeEntities(value).split(';')) {
        const i = decl.indexOf(':');
        if (i < 1) continue;
        const prop = decl.slice(0, i).trim().toLowerCase();
        const val = decl.slice(i + 1).trim();
        if (!STYLE_PROPS.has(prop) || !val) continue;
        if (/url\s*\(|expression|javascript:|behaviou?r|@import|[<>\\]/i.test(val)) continue;
        out.push(`${prop}: ${val}`);
    }
    return out.join('; ');
}

const ATTR_RE = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/g;

function cleanTag(name, rawAttrs) {
    const keep = ALLOWED[name];
    const attrs = [];
    let style = '';
    ATTR_RE.lastIndex = 0;
    let m;
    while ((m = ATTR_RE.exec(rawAttrs || ''))) {
        const attr = m[1].toLowerCase();
        const value = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : '');
        if (attr === 'style') { style = safeStyle(value); continue; }
        if (!keep.includes(attr)) continue;
        if (attr === 'href') {
            const u = safeUrl(value);
            if (u) attrs.push(`href="${escAttr(u)}"`);
        } else if (attr === 'src') {
            const u = safeUrl(value, { image: true });
            if (u) attrs.push(`src="${escAttr(u)}"`);
        } else if (attr === 'class') {
            // Only the dashboard's own button style is understood.
            if (/\bwut-button\b/.test(value)) attrs.push('class="wut-button"');
        } else if (['width', 'height', 'colspan', 'rowspan', 'cellpadding', 'cellspacing', 'border'].includes(attr)) {
            if (/^\d{1,4}%?$/.test(value.trim())) attrs.push(`${attr}="${value.trim()}"`);
        } else {
            attrs.push(`${attr}="${escAttr(decodeEntities(value).slice(0, 300))}"`);
        }
    }
    if (name === 'img' && !attrs.some(a => a.startsWith('src='))) return null;   // nothing to show
    if (style) attrs.push(`style="${escAttr(style)}"`);
    return attrs.length ? ' ' + attrs.join(' ') : '';
}

/** Allow-list clean-up. Returns an HTML fragment. */
function sanitize(html) {
    let s = String(html || '').replace(/\r\n?/g, '\n');
    s = s.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<![^>]*>/g, '').replace(/<\?[\s\S]*?\?>/g, '');
    for (const t of DROP_WITH_CONTENT) {
        s = s.replace(new RegExp(`<${t}\\b[\\s\\S]*?<\\/${t}\\s*>`, 'gi'), '');
        s = s.replace(new RegExp(`<${t}\\b[^>]*>`, 'gi'), '');            // an unclosed one
    }
    // Only <body>'s contents when a whole document was pasted.
    const body = s.match(/<body\b[^>]*>([\s\S]*?)(?:<\/body\s*>|$)/i);
    if (body) s = body[1];

    let out = '';
    let last = 0;
    const open = [];
    TAG_RE.lastIndex = 0;
    let m;
    while ((m = TAG_RE.exec(s))) {
        out += escText(s.slice(last, m.index));
        last = TAG_RE.lastIndex;
        const closing = m[1] === '/';
        const name = m[2].toLowerCase();
        if (!ALLOWED[name]) continue;                       // tag dropped, its text kept
        if (closing) {
            if (VOID.has(name)) continue;
            const at = open.lastIndexOf(name);
            if (at === -1) continue;                        // stray close
            while (open.length > at) out += `</${open.pop()}>`;
            continue;
        }
        const attrs = cleanTag(name, m[3]);
        if (attrs === null) continue;
        out += `<${name}${attrs}>`;
        if (!VOID.has(name)) open.push(name);
    }
    out += escText(s.slice(last));
    while (open.length) out += `</${open.pop()}>`;
    return out.trim();
}

const BUTTON_STYLE = `display:inline-block;background:${PURPLE};color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600;font-size:14px;`;
const HOUSE = {
    h1: 'margin:0 0 12px;font-size:24px;line-height:1.3;color:#111827;',
    h2: 'margin:0 0 10px;font-size:20px;line-height:1.35;color:#111827;',
    h3: 'margin:0 0 8px;font-size:17px;line-height:1.4;color:#111827;',
    h4: 'margin:0 0 8px;font-size:15px;line-height:1.4;color:#111827;',
    p: 'margin:0 0 14px;',
    ul: 'margin:0 0 14px;padding-left:22px;',
    ol: 'margin:0 0 14px;padding-left:22px;',
    li: 'margin:0 0 6px;',
    blockquote: 'margin:0 0 14px;padding:10px 14px;border-left:3px solid #c4b5fd;background:#f5f3ff;color:#4b5563;',
    hr: 'border:none;border-top:1px solid #e5e7eb;margin:20px 0;',
    a: `color:${PURPLE};`,
    img: 'max-width:100%;height:auto;border:0;'
};

/** House styles, inline, on tags the admin did not style themselves. */
function houseStyles(fragment) {
    return fragment.replace(/<(h[1-4]|p|ul|ol|li|blockquote|hr|a|img)\b([^>]*)>/g, (all, tag, attrs) => {
        if (tag === 'a' && /class="wut-button"/.test(attrs)) {
            return /\sstyle="/.test(attrs) ? all : `<a${attrs} style="${BUTTON_STYLE}">`;
        }
        if (/\sstyle="/.test(attrs)) return all;
        return `<${tag}${attrs} style="${HOUSE[tag]}">`;
    });
}

// Empty lines an editor leaves at the start or end (<p><br></p> and the like).
const EMPTY_BLOCK = /<(p|div|h[1-4])\b[^>]*>(?:\s|&nbsp;|\u00a0|<br\s*\/?>)*<\/\1>/;
function trimEmpty(fragment) {
    const lead = new RegExp('^(?:\\s|<br\\s*/?>|' + EMPTY_BLOCK.source + ')+');
    const tail = new RegExp('(?:\\s|<br\\s*/?>|' + EMPTY_BLOCK.source + ')+$');
    let s = fragment, before;
    do { before = s; s = s.replace(lead, '').replace(tail, ''); } while (s !== before);
    return s;
}

/** What the dashboard sends: clean, then styled. */
function prepare(html) {
    // Truly empty paragraphs (no text, not even a line break) add nothing.
    const clean = sanitize(html).replace(/<(p|div|span)\b[^>]*>\s*<\/\1>/g, '');
    return houseStyles(trimEmpty(clean));
}

/** HTML -> chat text. */
function toText(html) {
    let s = String(html || '');
    s = s.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
        const label = decodeEntities(inner.replace(/<[^>]+>/g, '')).trim();
        const url = decodeEntities(href).replace(/^mailto:/i, '');
        if (!label) return url;
        return label === url || label === decodeEntities(href) ? url : `${label} (${url})`;
    });
    // Bold is *bold* in chat, but only around a run of text: never around
    // whole paragraphs or lists.
    const BLOCK = /<(p|div|h[1-4]|ul|ol|li|blockquote|table|br|hr)\b/i;
    s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, t, inner) => {
        const plain = inner.replace(/<[^>]+>/g, '');
        return plain.trim() && !BLOCK.test(inner) ? `*${inner.trim()}*` : inner;
    });
    s = s.replace(/<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/gi, (_, inner) => {
        const plain = inner.replace(/<[^>]+>/g, '').trim();
        if (!plain) return '';
        return BLOCK.test(inner) ? `\n\n${inner}\n\n` : `\n\n*${inner.replace(/\*/g, '').trim()}*\n\n`;
    });
    s = s.replace(/<br\s*\/?>/gi, '\n')
         .replace(/<hr\b[^>]*>/gi, '\n\n')
         .replace(/<li\b[^>]*>/gi, '\n• ')
         .replace(/<\/(p|div|blockquote|ul|ol|table|tr|pre|center)>/gi, '\n\n')
         .replace(/<\/(td|th)>/gi, '  ')
         .replace(/<img\b[^>]*>/gi, '')
         .replace(/<[^>]+>/g, '');
    s = decodeEntities(s).replace(/ /g, ' ');
    return s.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
        .replace(/\n{3,}/g, '\n\n').trim();
}

/** Chat text -> HTML (paragraphs, line breaks, *bold*). */
function fromText(text) {
    const esc = String(text || '').replace(/\r\n?/g, '\n').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>');
    return esc.split(/\n{2,}/).map(p => p.trim()).filter(Boolean).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
}

module.exports = { sanitize, prepare, toText, fromText, houseStyles, trimEmpty };
