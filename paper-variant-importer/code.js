// Paper Variant Importer — builds component variants from a CSV + images.
// Each new variant = a copy of your selected component with the image square
// filled with the paper image and the text box set to the paper name.

figma.showUI(__html__, { width: 500, height: 720, themeColors: true });

// ---------- finding things ----------

function getTarget() {
  var sel = figma.currentPage.selection;
  if (sel.length !== 1) return null;
  var n = sel[0];
  // Let the user click any layer inside the component too.
  while (n && n.type !== 'COMPONENT' && n.type !== 'COMPONENT_SET' && n.type !== 'PAGE') n = n.parent;
  if (!n || n.type === 'PAGE') return null;
  if (n.type === 'COMPONENT_SET') return { set: n, template: n.defaultVariant };
  if (n.parent && n.parent.type === 'COMPONENT_SET') return { set: n.parent, template: n };
  return { set: null, template: n };
}

function canHoldImage(n) {
  return 'fills' in n && n.type !== 'TEXT' && n.type !== 'COMPONENT' && n.type !== 'COMPONENT_SET';
}

function findImageNode(root) {
  var nodes = root.findAll(canHoldImage);
  var hit = nodes.find(function (n) { return /image|img|kép|kep|photo|picture|swatch|minta|thumb/i.test(n.name); });
  if (!hit) hit = nodes.find(function (n) { return Math.abs(n.width - 110) <= 12 && Math.abs(n.height - 110) <= 12; });
  if (!hit) hit = nodes.find(function (n) { return Math.abs(n.width - n.height) < 2 && n.width >= 40; });
  return hit || null;
}

function findTextNode(root) {
  var texts = root.findAll(function (n) { return n.type === 'TEXT'; });
  return texts.find(function (n) { return /name|név|nev|title|label|paper|papír|papir/i.test(n.name); }) || texts[0] || null;
}

// ---------- variant names ("Paper=Munken, Category=Uncategorized") ----------

function parseProps(name) {
  var o = {}, order = [];
  if (name.indexOf('=') === -1) return { o: o, order: order };
  name.split(',').forEach(function (part) {
    var i = part.indexOf('=');
    if (i < 0) return;
    var k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
    if (!(k in o)) order.push(k);
    o[k] = v;
  });
  return { o: o, order: order };
}

function buildName(o, order) {
  return order.map(function (k) { return k + '=' + o[k]; }).join(', ');
}

// Commas and "=" have special meaning in variant names, so swap them out
// (the text box itself still gets the exact original name).
function cleanValue(v) {
  return String(v).replace(/\s*,\s*/g, ' - ').replace(/=/g, '-').replace(/\s+/g, ' ').trim();
}

// ---------- helpers ----------

async function loadFontsFor(t) {
  if (t.characters.length === 0) {
    if (t.fontName !== figma.mixed) await figma.loadFontAsync(t.fontName);
    return;
  }
  var fonts = t.getRangeAllFontNames(0, t.characters.length);
  for (var i = 0; i < fonts.length; i++) {
    try {
      await figma.loadFontAsync(fonts[i]);
    } catch (e) {
      throw new Error('Figma can\'t load the font "' + fonts[i].family + ' ' + fonts[i].style +
        '" used in the text box. Install it (or switch the text box to another font) and try again.');
    }
  }
}

function arrange(set) {
  if (set.layoutMode && set.layoutMode !== 'NONE') return; // set uses auto layout: leave it alone
  var kids = set.children.slice();
  if (!kids.length) return;
  var w = 0, h = 0;
  kids.forEach(function (k) { w = Math.max(w, k.width); h = Math.max(h, k.height); });
  var gap = 20, pad = 20;
  var cols = Math.max(1, Math.round(Math.sqrt(kids.length * h / w)));
  var rows = Math.ceil(kids.length / cols);
  kids.forEach(function (k, i) {
    k.x = pad + (i % cols) * (w + gap);
    k.y = pad + Math.floor(i / cols) * (h + gap);
  });
  set.resizeWithoutConstraints(pad * 2 + cols * w + (cols - 1) * gap, pad * 2 + rows * h + (rows - 1) * gap);
}

function sendStatus() {
  var t = getTarget();
  if (!t) {
    figma.ui.postMessage({ type: 'status', ok: false, text: 'Click your “Paper types” component on the canvas.' });
    return;
  }
  var img = findImageNode(t.template), txt = findTextNode(t.template);
  var problems = [];
  if (!img) problems.push('I can\'t spot the image square. Rename that layer to “Image”.');
  if (!txt) problems.push('I can\'t find a text box inside the component.');
  var count = t.set ? t.set.children.length : 1;
  figma.ui.postMessage({
    type: 'status',
    ok: problems.length === 0,
    text: problems.length ? problems.join(' ') :
      '“' + (t.set || t.template).name + '” selected (' + count + ' variant' + (count === 1 ? '' : 's') + ' now). ' +
      'Image layer: “' + img.name + '”, text layer: “' + txt.name + '”.'
  });
}

// ---------- the import ----------

async function runImport(items, replace) {
  var t = getTarget();
  if (!t) throw new Error('Nothing selected. Click your “Paper types” component first.');
  var template = t.template, set = t.set;
  if (!findImageNode(template)) throw new Error('Couldn\'t find the image square. Rename it to “Image” and try again.');
  var txtTemplate = findTextNode(template);
  if (!txtTemplate) throw new Error('Couldn\'t find the text box inside the component.');
  await loadFontsFor(txtTemplate);

  var originalName = (set || template).name;

  // Make sure every existing variant has a Paper and a Category property.
  var existing = set ? set.children.filter(function (c) { return c.type === 'COMPONENT'; }) : [template];
  var taken = {};      // paper name (lowercase) -> existing variant
  existing.forEach(function (v) {
    var p = parseProps(v.name);
    if (!('Paper' in p.o)) { p.o.Paper = 'Template'; p.order.push('Paper'); }
    if (!('Category' in p.o)) { p.o.Category = 'Uncategorized'; p.order.push('Category'); }
    v.name = buildName(p.o, p.order);
    taken[p.o.Paper.toLowerCase()] = v;
  });
  var seenThisRun = {};

  var tp = parseProps(template.name);
  var created = [], replaced = [], skipped = [], failed = [];

  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    var value = cleanValue(item.name);
    if (!value) continue;
    var key = value.toLowerCase();
    if (seenThisRun[key] || (taken[key] && !replace)) {
      skipped.push(item.name + (seenThisRun[key] ? ' (listed twice in the CSV)' : ''));
      figma.ui.postMessage({ type: 'progress', done: i + 1, total: items.length });
      continue;
    }
    seenThisRun[key] = true;
    if (taken[key] && replace) {
      try {
        var v = taken[key];
        var vImg = findImageNode(v), vTxt = findTextNode(v);
        if (!vImg || !vTxt) throw new Error('its image square or text box is missing');
        var newImage = figma.createImage(item.bytes);
        vImg.fills = [{ type: 'IMAGE', imageHash: newImage.hash, scaleMode: 'FILL' }];
        await loadFontsFor(vTxt);
        vTxt.characters = item.name;
        var cat = cleanValue(item.category || '');
        if (cat) {
          var vp = parseProps(v.name);
          vp.o.Category = cat;
          v.name = buildName(vp.o, vp.order);
        }
        replaced.push(item.name);
      } catch (e) {
        failed.push(item.name + ' (' + (e && e.message ? e.message : e) + ')');
      }
      figma.ui.postMessage({ type: 'progress', done: i + 1, total: items.length });
      continue;
    }
    var clone = null;
    try {
      var image = figma.createImage(item.bytes);
      clone = template.clone();
      var props = Object.assign({}, tp.o, { Paper: value, Category: cleanValue(item.category || '') || 'Uncategorized' });
      clone.name = buildName(props, tp.order);
      findImageNode(clone).fills = [{ type: 'IMAGE', imageHash: image.hash, scaleMode: 'FILL' }];
      findTextNode(clone).characters = item.name;
      created.push(clone);
    } catch (e) {
      if (clone) clone.remove();
      failed.push(item.name + ' (' + (e && e.message ? e.message : e) + ')');
    }
    figma.ui.postMessage({ type: 'progress', done: i + 1, total: items.length });
  }

  if (created.length || replaced.length) {
    if (!set) {
      set = figma.combineAsVariants([template].concat(created), template.parent);
      set.name = originalName;
    }
    if (created.length) arrange(set);
    figma.currentPage.selection = [set];
    figma.viewport.scrollAndZoomIntoView([set]);
  }

  figma.notify('Created ' + created.length + ', replaced ' + replaced.length + ' paper variant(s).');
  figma.ui.postMessage({ type: 'done', created: created.length, replaced: replaced, skipped: skipped, failed: failed });
}

figma.ui.onmessage = async function (msg) {
  if (msg.type === 'check') sendStatus();
  if (msg.type === 'close') figma.closePlugin();
  if (msg.type === 'import') {
    try {
      await runImport(msg.items, !!msg.replace);
    } catch (e) {
      figma.ui.postMessage({ type: 'error', message: String(e && e.message ? e.message : e) });
    }
  }
};

figma.on('selectionchange', sendStatus);
sendStatus();
