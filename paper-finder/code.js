// Paper Finder — type part of a paper name, click a result, and the selected
// "Paper types" instances switch to it. With nothing selected, a click drops
// a new instance in the middle of the screen.

figma.showUI(__html__, { width: 460, height: 680, themeColors: true });

var state = { set: null, instances: [], papers: [] };
var thumbCache = new Map(); // variant id -> PNG bytes
var runId = 0;

function hasPaper(set) {
  try {
    var d = set.componentPropertyDefinitions;
    return !!(d && d.Paper && d.Paper.type === 'VARIANT');
  } catch (e) { return false; } // sets with naming conflicts throw here
}

function parseProps(name) {
  var o = {};
  name.split(',').forEach(function (part) {
    var i = part.indexOf('=');
    if (i > 0) o[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  return o;
}

function setOf(node) {
  var p = node;
  while (p && p.type !== 'COMPONENT_SET' && p.type !== 'PAGE' && p.type !== 'DOCUMENT') p = p.parent;
  return p && p.type === 'COMPONENT_SET' && hasPaper(p) ? p : null;
}

async function collect() {
  var my = ++runId;
  var sel = figma.currentPage.selection;
  var candidates = [];
  sel.forEach(function (n) {
    if (n.type === 'INSTANCE') candidates.push(n);
    else if ('findAllWithCriteria' in n) candidates = candidates.concat(n.findAllWithCriteria({ types: ['INSTANCE'] }));
  });
  candidates = candidates.slice(0, 3000);

  var set = null, instances = [];
  for (var i = 0; i < candidates.length; i++) {
    var mc = await candidates[i].getMainComponentAsync();
    if (!mc || !mc.parent || mc.parent.type !== 'COMPONENT_SET' || !hasPaper(mc.parent)) continue;
    if (!set) set = mc.parent;
    if (mc.parent.id === set.id) instances.push(candidates[i]);
  }
  if (!set) for (var j = 0; j < sel.length && !set; j++) set = setOf(sel[j]); // the set itself / a variant is selected
  if (!set) set = figma.currentPage.findOne(function (n) { return n.type === 'COMPONENT_SET' && hasPaper(n); });
  if (my !== runId) return; // a newer selection change took over

  state.set = set;
  state.instances = instances;
  state.papers = [];
  var current = null;
  if (set) {
    set.children.forEach(function (v) {
      if (v.type !== 'COMPONENT') return;
      var p = parseProps(v.name);
      if (p.Paper) state.papers.push({ id: v.id, paper: p.Paper, category: p.Category || '', props: p });
    });
    state.papers.sort(function (a, b) { return a.paper.localeCompare(b.paper); });
    if (instances.length) {
      try { current = instances[0].componentProperties.Paper.value; } catch (e) {}
    }
  }

  figma.ui.postMessage({
    type: 'state',
    found: !!set,
    setName: set ? set.name : '',
    count: instances.length,
    current: current,
    papers: state.papers.map(function (p) { return { id: p.id, paper: p.paper, category: p.category }; })
  });
  sendThumbs(my);
}

function findImageNode(root) {
  return root.findOne(function (n) {
    return 'fills' in n && Array.isArray(n.fills) && n.fills.some(function (f) { return f.type === 'IMAGE'; });
  });
}

async function sendThumbs(my) {
  var batch = [];
  for (var i = 0; i < state.papers.length; i++) {
    if (my !== runId) return;
    var p = state.papers[i];
    var bytes = thumbCache.get(p.id);
    if (!bytes) {
      try {
        var v = await figma.getNodeByIdAsync(p.id);
        var img = v && findImageNode(v);
        if (img) {
          bytes = await img.exportAsync({ format: 'PNG', constraint: { type: 'WIDTH', value: 96 } });
          thumbCache.set(p.id, bytes);
        }
      } catch (e) { /* no thumbnail, no problem */ }
    }
    if (bytes) batch.push({ id: p.id, bytes: bytes });
    if (batch.length >= 10) { figma.ui.postMessage({ type: 'thumbs', items: batch }); batch = []; }
  }
  if (batch.length) figma.ui.postMessage({ type: 'thumbs', items: batch });
}

async function apply(id) {
  var p = state.papers.find(function (x) { return x.id === id; });
  if (!p || !state.set) return;

  if (state.instances.length) {
    var ok = 0, failed = 0;
    state.instances.forEach(function (inst) {
      try {
        var props = { Paper: p.paper };
        if (p.category) props.Category = p.category;
        inst.setProperties(props);
        ok++;
      } catch (e) { failed++; }
    });
    figma.notify('Switched ' + ok + ' to ' + p.paper + (failed ? ' (' + failed + ' couldn\'t switch)' : ''));
  } else {
    var variant = await figma.getNodeByIdAsync(p.id);
    if (!variant) return;
    var inst = variant.createInstance();
    var c = figma.viewport.center;
    inst.x = Math.round(c.x - inst.width / 2);
    inst.y = Math.round(c.y - inst.height / 2);
    figma.currentPage.appendChild(inst);
    figma.currentPage.selection = [inst]; // next click will switch this one
    figma.notify('Placed ' + p.paper);
  }
  collect();
}

figma.ui.onmessage = function (msg) {
  if (msg.type === 'apply') apply(msg.id);
  if (msg.type === 'close') figma.closePlugin();
};
figma.on('selectionchange', collect);
figma.on('currentpagechange', collect);
collect();
