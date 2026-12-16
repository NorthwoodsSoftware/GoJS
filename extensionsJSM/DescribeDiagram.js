/*
 *  Copyright 1998-2026 by Northwoods Software Corporation. All Rights Reserved.
 */
/*
 * This is an extension and not part of the main GoJS library.
 * The source code for this is at extensionsJSM/DescribeDiagram.ts.
 * Note that the API for this class may change with any version, even point releases.
 * If you intend to use an extension in production, you should copy the code to your own source directory.
 * Extensions can be found in the GoJS kit under the extensions or extensionsJSM folders.
 * See the Extensions learn page (https://gojs.net/learn/extensions) for more information.
 */
import go from 'gojs';
/**
 * Describe what the Diagram currently shows, and find likely visual problems.
 * @param diagram - a Diagram that has completed its layout
 * @param options - optional limits and thresholds
 */
export function describeDiagram(diagram, options) {
    var _a, _b, _c, _d;
    const maxParts = (_a = options === null || options === void 0 ? void 0 : options.maxParts) !== null && _a !== void 0 ? _a : 500;
    const maxPerCode = (_b = options === null || options === void 0 ? void 0 : options.maxProblemsPerCode) !== null && _b !== void 0 ? _b : 10;
    const minTextPixels = (_c = options === null || options === void 0 ? void 0 : options.minTextPixels) !== null && _c !== void 0 ? _c : 7;
    const minContrast = (_d = options === null || options === void 0 ? void 0 : options.minContrast) !== null && _d !== void 0 ? _d : 1.5;
    const viewport = diagram.viewportBounds;
    const desc = {
        view: {
            width: round(viewport.width * diagram.scale),
            height: round(viewport.height * diagram.scale),
            scale: round(diagram.scale, 1000),
            viewport: bounds(viewport),
            document: bounds(diagram.documentBounds)
        },
        counts: { nodes: 0, groups: 0, links: 0, selected: diagram.selection.count, notInView: 0 },
        nodes: [],
        links: [],
        problems: []
    };
    const problemCounts = new Map();
    function problem(code, severity, message, keys) {
        var _a;
        const n = (_a = problemCounts.get(code)) !== null && _a !== void 0 ? _a : 0;
        problemCounts.set(code, n + 1);
        if (n < maxPerCode)
            desc.problems.push({ code, severity, message, keys });
    }
    // Nodes and Groups, excluding the Nodes that are labels on Links
    const nodes = [];
    diagram.nodes.each((n) => {
        if (n.layer === null || n.layer.isTemporary || n.isLinkLabel)
            return;
        nodes.push(n);
    });
    const notInView = [];
    for (const n of nodes) {
        if (n instanceof go.Group)
            desc.counts.groups++;
        else
            desc.counts.nodes++;
        const visible = n.isVisible();
        const b = n.actualBounds;
        const inView = visible && b.isReal() && viewport.intersectsRect(b);
        if (visible && b.isReal() && !inView)
            notInView.push(keyOf(n)); // unplaced nodes are reported as node-no-size
        if (desc.nodes.length < maxParts) {
            const nd = {
                key: keyOf(n),
                category: n.category,
                isGroup: n instanceof go.Group,
                bounds: bounds(b),
                text: visibleText(n)
            };
            if (n.containingGroup !== null)
                nd.group = keyOf(n.containingGroup);
            if (!visible)
                nd.visible = false;
            else if (!inView && b.isReal())
                nd.inView = false;
            if (n.isSelected)
                nd.selected = true;
            desc.nodes.push(nd);
        }
        else {
            desc.truncated = true;
        }
        // Only when the Diagram defines named templates: with just a default template, categories are used for something else,
        // as in a tree view that shows the same data as another Diagram
        const tmap = n instanceof go.Group ? diagram.groupTemplateMap : diagram.nodeTemplateMap;
        if (n.category !== '' && n.data !== null && hasNamedTemplates(tmap) && !tmap.has(n.category)) {
            problem('no-template-for-category', 'warning', `${n instanceof go.Group ? 'Group' : 'Node'} ${label(n)} has category "${n.category}", ` +
                'but there is no template with that name, so it uses the default template', [keyOf(n)]);
        }
        if (visible && (!b.isReal() || b.width === 0 || b.height === 0)) {
            problem('node-no-size', 'error', `Node ${label(n)} has bounds ${fmtBounds(b)}, so it is not seen` +
                (b.isReal() ? '' : '; it may have no location, if the Diagram has no layout and the data has no location'), [keyOf(n)]);
        }
    }
    desc.counts.notInView = notInView.length;
    if (notInView.length > 0) {
        problem('not-in-view', 'info', `${notInView.length} of ${nodes.length} nodes are outside the viewport` +
            ` (${fmtBounds(viewport)}); scroll or zoom, or set Diagram.initialAutoScale, to see them`, notInView.slice(0, 20));
    }
    // Nodes drawn exactly on top of each other: usually no layout and no locations, so they all sit at 0,0
    const stacks = new Map();
    for (const n of nodes) {
        const b = n.actualBounds;
        if (!n.isVisible() || !b.isReal() || b.width === 0 || b.height === 0)
            continue;
        const id = bounds(b).join();
        const s = stacks.get(id);
        if (s === undefined)
            stacks.set(id, [n]);
        else
            s.push(n);
    }
    const stacked = new Set();
    stacks.forEach((s) => {
        if (s.length < 2)
            return;
        s.forEach((n) => stacked.add(n));
        problem('nodes-stacked', 'warning', `${s.length} nodes are drawn exactly on top of each other at ${fmtBounds(s[0].actualBounds)}: ` +
            s.slice(0, 5).map(label).join(', ') + (s.length > 5 ? ', ...' : '') +
            '; give them locations, or set Diagram.layout', s.slice(0, 20).map(keyOf));
    });
    // Overlapping Nodes, other than a Group and its members, ignoring slivers of under 3px;
    // a warning when the overlap covers at least a quarter of the smaller Node, otherwise info
    const reported = new Set();
    for (const n of nodes) {
        if (!n.isVisible())
            continue;
        const b = n.actualBounds;
        if (!b.isReal() || b.width === 0 || b.height === 0)
            continue;
        diagram.findPartsIn(b, true, false).each((p) => {
            if (p === n || !(p instanceof go.Node) || p.isLinkLabel || !p.isVisible() || p.layer === null || p.layer.isTemporary)
                return;
            if (n.isMemberOf(p) || p.isMemberOf(n))
                return;
            if (stacked.has(n) && stacked.has(p) && bounds(n.actualBounds).join() === bounds(p.actualBounds).join())
                return;
            const pairId = pairKey(n, p);
            if (reported.has(pairId))
                return;
            reported.add(pairId);
            const pb = p.actualBounds;
            const o = b.copy().intersectRect(pb);
            if (o.width < 3 || o.height < 3)
                return;
            const fraction = (o.width * o.height) / Math.min(b.width * b.height, pb.width * pb.height);
            problem('node-overlap', fraction >= 0.25 ? 'warning' : 'info', `Nodes ${label(n)} and ${label(p)} overlap by ${round(o.width)}x${round(o.height)} (${Math.round(fraction * 100)}% of the smaller one)`, [keyOf(n), keyOf(p)]);
        });
    }
    // Links
    diagram.links.each((l) => {
        if (l.layer === null || l.layer.isTemporary)
            return;
        desc.counts.links++;
        const visible = l.isVisible();
        const pts = [];
        l.points.each((pt) => { pts.push(round(pt.x), round(pt.y)); });
        if (desc.links.length < maxParts) {
            const ld = {
                key: keyOf(l),
                category: l.category,
                from: l.fromNode !== null ? keyOf(l.fromNode) : null,
                to: l.toNode !== null ? keyOf(l.toNode) : null,
                points: pts,
                text: visibleText(l)
            };
            l.labelNodes.each((ln) => { if (ln.isVisible())
                ld.text.push(...visibleText(ln)); });
            if (!visible)
                ld.visible = false;
            if (l.isSelected)
                ld.selected = true;
            desc.links.push(ld);
        }
        else {
            desc.truncated = true;
        }
        if (l.category !== '' && l.data !== null && hasNamedTemplates(diagram.linkTemplateMap) && !diagram.linkTemplateMap.has(l.category)) {
            problem('no-template-for-category', 'warning', `Link ${linkLabel(l)} has category "${l.category}", ` +
                'but there is no template with that name, so it uses the default template', [keyOf(l)]);
        }
        if (!visible)
            return;
        // a Link with no path Shape draws nothing on purpose, as in a tree view; one to a hidden Node is hidden too
        const endHidden = (l.fromNode !== null && !l.fromNode.isVisible()) || (l.toNode !== null && !l.toNode.isVisible());
        if (l.pointsCount < 2 && l.path !== null && !endHidden) {
            problem('link-not-drawn', 'error', `Link ${linkLabel(l)} has no route, so it is not drawn` +
                (l.fromNode === null || l.toNode === null ? '; it is missing a node at one or both ends' : ''), [keyOf(l)]);
            return;
        }
        // segments that pass through Nodes other than the Link's ends and the Groups containing them.
        // Only for Links drawn as straight segments: a Bezier Link's points are control points, not its path.
        // Groups are not checked, because links across lanes, pools, and lifelines are normal.
        // This is "info": crossings are sometimes unavoidable, but a better layout or routing may avoid them.
        const crossed = new Set();
        const straight = l.curve !== go.Curve.Bezier && l.fromNode !== l.toNode;
        for (let i = 0; straight && i + 1 < l.pointsCount; i++) {
            const p1 = l.getPoint(i);
            const p2 = l.getPoint(i + 1);
            const seg = new go.Rect(p1, p2);
            diagram.findPartsIn(seg.inflate(1, 1), true, false).each((p) => {
                if (!(p instanceof go.Node) || p instanceof go.Group || crossed.has(p) || p.isLinkLabel || !p.isVisible() || p.layer === null || p.layer.isTemporary)
                    return;
                if (isEndOrContainer(l, p))
                    return;
                const b = p.actualBounds.copy().inflate(-2, -2); // ignore grazing the edges
                if (b.width <= 0 || b.height <= 0)
                    return;
                if (go.Rect.intersectsLineSegment(b.x, b.y, b.width, b.height, p1.x, p1.y, p2.x, p2.y))
                    crossed.add(p);
            });
        }
        crossed.forEach((p) => {
            problem('link-crosses-node', 'info', `Link ${linkLabel(l)} passes through Node ${label(p)}`, [keyOf(l), keyOf(p)]);
        });
    });
    // Text: cut off, too small to read at the current scale, or too close to its background color
    const background = diagramBackground(diagram);
    const tooSmall = [];
    let smallest = Infinity;
    const allParts = [...nodes];
    diagram.links.each((l) => { if (l.layer !== null && !l.layer.isTemporary)
        allParts.push(l); });
    diagram.nodes.each((n) => { if (n.isLinkLabel && n.layer !== null && !n.layer.isTemporary)
        allParts.push(n); });
    for (const part of allParts) {
        if (!part.isVisible())
            continue;
        walkTextBlocks(part, (tb) => {
            if (tb.text === '' || !tb.isVisibleObject())
                return;
            if (tb.isOverflowed) {
                // with an ellipsis, the template chose to shorten long text, so this is only info
                problem('text-cut-off', tb.overflow === go.TextOverflow.Ellipsis ? 'info' : 'warning', `Text "${short(tb.text)}" in ${label(part)} is cut off; ` +
                    'make room for it, or allow more lines, or show the full text in a tooltip', [keyOf(part)]);
            }
            const px = fontPixels(tb.font) * tb.getDocumentScale() * diagram.scale;
            if (px > 0 && px < minTextPixels) {
                tooSmall.push(keyOf(part));
                smallest = Math.min(smallest, px);
            }
            const fg = solidColor(tb.stroke);
            const bg = textBackground(tb, background);
            if (fg !== null && bg !== null) {
                const ratio = contrast(fg, bg);
                if (ratio < minContrast) {
                    problem('text-low-contrast', 'warning', `Text "${short(tb.text)}" in ${label(part)} is ${cssColor(fg)} on ${cssColor(bg)}` +
                        ` (contrast ${round(ratio)}:1), so it is hard or impossible to read`, [keyOf(part)]);
                }
            }
        });
    }
    if (tooSmall.length > 0) {
        problem('text-too-small', 'info', `${tooSmall.length} text blocks render smaller than ${minTextPixels}px at scale ${round(diagram.scale, 1000)}` +
            ` (smallest ${round(smallest)}px)`, [...new Set(tooSmall)].slice(0, 20));
    }
    // say how many problems were not listed
    problemCounts.forEach((n, code) => {
        if (n > maxPerCode) {
            desc.problems.push({ code, severity: 'info', message: `... and ${n - maxPerCode} more "${code}" problems`, keys: [] });
        }
    });
    return desc;
}
/**
 * Format a {@link DiagramDescription} as compact text, one line per Node, Link, and problem.
 * @param desc - the result of {@link describeDiagram}
 */
export function formatDescription(desc) {
    const v = desc.view;
    const c = desc.counts;
    const lines = [];
    lines.push(`Diagram ${v.width}x${v.height}px at scale ${v.scale}, viewport ${fmtB(v.viewport)}, document ${fmtB(v.document)}`);
    lines.push(`${c.nodes} nodes, ${c.groups} groups, ${c.links} links, ${c.selected} selected, ${c.notInView} not in view`);
    if (desc.nodes.length > 0)
        lines.push('Nodes:');
    for (const n of desc.nodes) {
        let s = `  ${JSON.stringify(n.key)}`;
        if (n.isGroup)
            s += ' (group)';
        if (n.category !== '')
            s += ` [${n.category}]`;
        s += ` ${fmtB(n.bounds)}`;
        if (n.group !== undefined)
            s += ` in ${JSON.stringify(n.group)}`;
        if (n.visible === false)
            s += ' hidden';
        if (n.inView === false)
            s += ' out of view';
        if (n.selected)
            s += ' selected';
        if (n.text.length > 0)
            s += ' ' + n.text.map((t) => JSON.stringify(t)).join(' ');
        lines.push(s);
    }
    if (desc.links.length > 0)
        lines.push('Links:');
    for (const l of desc.links) {
        let s = `  ${JSON.stringify(l.from)} -> ${JSON.stringify(l.to)}`;
        if (l.category !== '')
            s += ` [${l.category}]`;
        s += ` ${l.points.length / 2} points`;
        if (l.points.length >= 4) {
            s += ` from ${l.points[0]},${l.points[1]} to ${l.points[l.points.length - 2]},${l.points[l.points.length - 1]}`;
        }
        if (l.visible === false)
            s += ' hidden';
        if (l.selected)
            s += ' selected';
        if (l.text.length > 0)
            s += ' ' + l.text.map((t) => JSON.stringify(t)).join(' ');
        lines.push(s);
    }
    if (desc.truncated)
        lines.push('  (more parts not listed)');
    lines.push(desc.problems.length === 0 ? 'Problems: none found' : 'Problems:');
    for (const p of desc.problems)
        lines.push(`  ${p.severity} ${p.code}: ${p.message}`);
    return lines.join('\n');
}
// --- helpers ---
function round(n, factor = 10) {
    return isFinite(n) ? Math.round(n * factor) / factor : n;
}
function bounds(r) {
    return [round(r.x), round(r.y), round(r.width), round(r.height)];
}
function fmtB(b) {
    return `(${b[0]},${b[1]} ${b[2]}x${b[3]})`;
}
function fmtBounds(r) {
    return fmtB(bounds(r));
}
// Whether a template map has templates other than the default and the predefined "Comment" and "LinkLabel" ones
function hasNamedTemplates(map) {
    return map.any((kvp) => kvp.key !== '' && kvp.key !== 'Comment' && kvp.key !== 'LinkLabel');
}
function keyOf(part) {
    const k = part.key;
    return k === undefined ? null : k;
}
function label(part) {
    const k = keyOf(part);
    if (k !== null)
        return JSON.stringify(k);
    return part.name !== '' ? `named "${part.name}"` : part.toString();
}
function linkLabel(l) {
    const from = l.fromNode !== null ? label(l.fromNode) : '(none)';
    const to = l.toNode !== null ? label(l.toNode) : '(none)';
    const k = keyOf(l);
    return `${from} -> ${to}` + (k !== null ? ` (key ${JSON.stringify(k)})` : '');
}
// An identifier for an unordered pair of Parts
const partIds = new WeakMap();
let nextPartId = 1;
function pairKey(a, b) {
    const id = (p) => {
        let i = partIds.get(p);
        if (i === undefined) {
            i = nextPartId++;
            partIds.set(p, i);
        }
        return i;
    };
    const ia = id(a);
    const ib = id(b);
    return ia < ib ? ia + '|' + ib : ib + '|' + ia;
}
function short(s) {
    const one = s.replace(/\s+/g, ' ').trim();
    return one.length > 40 ? one.substring(0, 37) + '...' : one;
}
// Is the node one of the Link's ends, a Group containing one of them, or a member of one of them (as with ports in Groups)?
function isEndOrContainer(l, n) {
    for (const end of [l.fromNode, l.toNode]) {
        if (end === null)
            continue;
        if (end === n || end.isMemberOf(n) || n.isMemberOf(end))
            return true;
    }
    return false;
}
function walkTextBlocks(obj, fn) {
    if (obj instanceof go.TextBlock) {
        fn(obj);
    }
    else if (obj instanceof go.Panel) {
        obj.elements.each((e) => { if (e.visible)
            walkTextBlocks(e, fn); });
    }
}
function visibleText(part) {
    const texts = [];
    walkTextBlocks(part, (tb) => {
        if (tb.text !== '')
            texts.push(tb.text.length > 80 ? tb.text.substring(0, 77) + '...' : tb.text);
    });
    return texts;
}
function fontPixels(font) {
    const m = /(\d+(?:\.\d+)?)(px|pt|em|rem)/.exec(font);
    if (m === null)
        return 0;
    const n = parseFloat(m[1]);
    switch (m[2]) {
        case 'pt': return n * 4 / 3;
        case 'em':
        case 'rem': return n * 16;
        default: return n;
    }
}
let colorCtx;
const colorCache = new Map();
// Parse a CSS color string, using a canvas to understand named colors and every CSS syntax
function parseColor(css) {
    const cached = colorCache.get(css);
    if (cached !== undefined)
        return cached;
    let result = null;
    if (colorCtx === undefined) {
        colorCtx = (typeof document !== 'undefined') ? document.createElement('canvas').getContext('2d') : null;
    }
    if (colorCtx !== null) {
        colorCtx.fillStyle = '#010203'; // a sentinel, to detect invalid colors
        colorCtx.fillStyle = css;
        const s = String(colorCtx.fillStyle);
        if (s !== '#010203' || css.replace(/\s/g, '').toLowerCase() === '#010203') {
            let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(s);
            if (m !== null) {
                result = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), 1];
            }
            else {
                m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/.exec(s);
                if (m !== null)
                    result = [+m[1], +m[2], +m[3], m[4] !== undefined ? +m[4] : 1];
            }
        }
    }
    colorCache.set(css, result);
    return result;
}
function solidColor(brush) {
    if (brush === null)
        return null;
    if (typeof brush === 'string')
        return parseColor(brush);
    if (brush instanceof go.Brush && brush.type === go.BrushType.Solid)
        return parseColor(brush.color);
    return null; // gradients and patterns are not checked
}
// The color behind a TextBlock: its own background, or that of an enclosing Panel,
// or the main element of an enclosing "Auto" Panel, or of a "Spot" Panel when the text's center is over it,
// or else the Diagram's background.
// Returns null when the background is unknown: a gradient, a pattern, or a Picture, so no contrast check is made.
const UNKNOWN = 'unknown';
function textBackground(tb, diagramBg) {
    const own = brushBehind(tb.background);
    if (own !== null)
        return own === UNKNOWN ? null : own;
    const center = tb.getDocumentBounds().center;
    let child = tb;
    for (let p = tb.panel; p !== null; child = p, p = p.panel) {
        const name = p.type.name;
        if (name === 'Auto' || name === 'Spot') {
            const main = p.findMainElement();
            if (main !== null && main !== child && (name === 'Auto' || main.getDocumentBounds().containsPoint(center))) {
                if (main instanceof go.Picture)
                    return null;
                if (main instanceof go.Shape) {
                    const fill = brushBehind(main.fill, main.opacity);
                    if (fill !== null)
                        return fill === UNKNOWN ? null : fill;
                }
                const mbg = brushBehind(main.background, main.opacity);
                if (mbg !== null)
                    return mbg === UNKNOWN ? null : mbg;
            }
        }
        const bg = brushBehind(p.background, p.opacity);
        if (bg !== null)
            return bg === UNKNOWN ? null : bg;
    }
    return diagramBg;
}
// For a fill or background: null if it lets what is behind show through (no brush, or under 75% opaque),
// UNKNOWN for a gradient or pattern, else its color
function brushBehind(brush, opacity = 1) {
    if (brush === null)
        return null;
    const c = solidColor(brush);
    if (c === null)
        return UNKNOWN;
    return c[3] * opacity >= 0.75 ? c : null;
}
function diagramBackground(diagram) {
    let el = diagram.div;
    while (el !== null && typeof getComputedStyle === 'function') {
        const c = parseColor(getComputedStyle(el).backgroundColor);
        if (c !== null && c[3] >= 0.5)
            return c;
        el = el.parentElement;
    }
    return parseColor('white');
}
function luminance(c) {
    const f = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}
// WCAG contrast ratio, from 1 (same) to 21 (black on white)
function contrast(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
function cssColor(c) {
    const hex = (v) => ('0' + Math.round(v).toString(16)).slice(-2);
    return '#' + hex(c[0]) + hex(c[1]) + hex(c[2]);
}
