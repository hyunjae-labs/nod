// A small page model: enough HTML and DOM for reading a page and working in its forms.
const VOID = /^(input|br|img|meta|link|hr)$/;
const BLOCK = /^(div|p|h1|h2|h3|form|section|header|footer|nav|ul|ol|li|table|tr|main|label|button|fieldset|body)$/;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const unesc = (s) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

class Ev {
  constructor(type, o = {}) {
    Object.assign(this, o);
    this.type = type;
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {}
}
class Text {
  constructor(t) {
    this.data = t;
    this.nodeType = 3;
  }
  get textContent() {
    return this.data;
  }
}

export class El {
  constructor(tag, attrs = {}) {
    this.tag = tag;
    this.attrs = attrs;
    this.childNodes = [];
    this.parentElement = null;
    this.nodeType = 1;
    this.style = new Proxy(
      {},
      {
        set: (o, k, v) => {
          o[k] = v;
          if (k === "display") {
            if (v === "none") this.attrs.hidden = "";
            else delete this.attrs.hidden;
          }
          return true;
        },
        get: (o, k) =>
          o[k] ??
          (k === "display" && "hidden" in this.attrs
            ? "none"
            : typeof k === "string"
              ? /^(set|remove)Property$/.test(k)
                ? () => {}
                : ""
              : undefined),
      },
    );
  }
  get tagName() {
    return this.tag.toUpperCase();
  }
  get nodeName() {
    return this.tagName;
  }
  get localName() {
    return this.tag;
  }
  get parentNode() {
    return this.parentElement;
  }
  get children() {
    return this.childNodes.filter((c) => c instanceof El);
  }
  get childElementCount() {
    return this.children.length;
  }
  get firstElementChild() {
    return this.children[0] || null;
  }
  get nextElementSibling() {
    const l = this.parentElement?.children || [];
    return l[l.indexOf(this) + 1] || null;
  }
  get previousElementSibling() {
    const l = this.parentElement?.children || [];
    return l[l.indexOf(this) - 1] || null;
  }
  get id() {
    return this.attrs.id || "";
  }
  get name() {
    return this.attrs.name || "";
  }
  get type() {
    return this.attrs.type || (this.tag === "button" ? "submit" : this.tag === "input" ? "text" : "");
  }
  get className() {
    return this.attrs.class || "";
  }
  get placeholder() {
    return this.attrs.placeholder || "";
  }
  get href() {
    return this.attrs.href ? new URL(this.attrs.href, this.doc?.url).href : "";
  }
  get classList() {
    const l = this.className.split(/\s+/).filter(Boolean);
    return Object.assign(l, {
      contains: (c) => l.includes(c),
      add: (c) => {
        this.attrs.class = [...l, c].join(" ");
      },
      remove: (c) => {
        this.attrs.class = l.filter((x) => x !== c).join(" ");
      },
    });
  }
  get dataset() {
    return Object.fromEntries(
      Object.entries(this.attrs)
        .filter(([k]) => k.startsWith("data-"))
        .map(([k, v]) => [k.slice(5), v]),
    );
  }
  get attributes() {
    return Object.entries(this.attrs).map(([name, value]) => ({ name, value }));
  }
  get disabled() {
    return "disabled" in this.attrs;
  }
  set disabled(v) {
    v ? (this.attrs.disabled = "") : delete this.attrs.disabled;
  }
  get required() {
    return "required" in this.attrs;
  }
  get readOnly() {
    return "readonly" in this.attrs;
  }
  get hidden() {
    return "hidden" in this.attrs;
  }
  set hidden(v) {
    v ? (this.attrs.hidden = "") : delete this.attrs.hidden;
  }
  getAttribute(n) {
    return this.attrs[n] ?? null;
  }
  hasAttribute(n) {
    return n in this.attrs;
  }
  setAttribute(n, v) {
    this.attrs[n] = String(v);
  }
  removeAttribute(n) {
    delete this.attrs[n];
  }
  getAttributeNames() {
    return Object.keys(this.attrs);
  }
  get textContent() {
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(t) {
    this.childNodes = [new Text(t)];
  }
  get shown() {
    for (let e = this; e; e = e.parentElement) if ("hidden" in e.attrs) return false;
    return true;
  }
  get offsetParent() {
    return this.shown ? this.doc?.body || null : null;
  }
  get offsetWidth() {
    return this.shown ? 200 : 0;
  }
  get offsetHeight() {
    return this.shown ? 32 : 0;
  }
  getBoundingClientRect() {
    const i = this.doc ? this.doc.querySelectorAll("*").indexOf(this) : 0;
    return this.shown
      ? { x: 40, y: 20 + i * 24, left: 40, top: 20 + i * 24, right: 240, bottom: 52 + i * 24, width: 200, height: 32 }
      : { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
  getClientRects() {
    return this.shown ? [this.getBoundingClientRect()] : [];
  }
  get innerText() {
    const walk = (n) => {
      if (n instanceof Text) return n.data;
      if ("hidden" in n.attrs || /^(script|style|title|head|option)$/.test(n.tag)) return "";
      if (n.tag === "br") return "\n";
      const t = n.childNodes.map(walk).join("");
      return BLOCK.test(n.tag) ? "\n" + t + "\n" : t + (n.tag === "td" || n.tag === "th" ? "\t" : "");
    };
    return walk(this)
      .split("\n")
      .map((l) => l.replace(/[ ]+/g, " ").trim())
      .join("\n")
      .replace(/\n{2,}/g, "\n")
      .trim();
  }
  set innerText(t) {
    this.textContent = t;
  }
  get innerHTML() {
    return this.childNodes.map((c) => (c instanceof Text ? esc(c.data) : c.outerHTML)).join("");
  }
  get outerHTML() {
    const a = Object.entries(this.attrs)
      .map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${esc(v)}"`))
      .join("");
    return VOID.test(this.tag) ? `<${this.tag}${a}>` : `<${this.tag}${a}>${this.innerHTML}</${this.tag}>`;
  }
  all() {
    return this.children.flatMap((c) => [c, ...c.all()]);
  }
  matches(sel) {
    return sel.split(",").some((s) => fits(this, s.trim()));
  }
  querySelectorAll(sel) {
    return this.all().filter((e) => e.matches(sel));
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  getElementsByTagName(t) {
    return this.querySelectorAll(t);
  }
  getElementsByClassName(c) {
    return this.querySelectorAll("." + c);
  }
  closest(sel) {
    for (let e = this; e; e = e.parentElement) if (e.matches(sel)) return e;
    return null;
  }
  contains(o) {
    for (let e = o; e; e = e.parentElement) if (e === this) return true;
    return false;
  }
  get form() {
    return this.closest("form");
  }
  get labels() {
    return this.id ? this.doc.querySelectorAll(`label[for=${this.id}]`) : [];
  }
  get htmlFor() {
    return this.attrs.for || "";
  }
  get elements() {
    return this.querySelectorAll("input,select,textarea,button");
  }
  get options() {
    return this.querySelectorAll("option");
  }
  remove() {
    const p = this.parentElement;
    if (p) p.childNodes = p.childNodes.filter((c) => c !== this);
  }
  focus() {
    this.doc.activeElement = this;
  }
  blur() {}
  scrollIntoView() {}
  select() {}
  addEventListener() {}
  removeEventListener() {}
  click() {
    if (this.disabled) return;
    if (this.tag === "label")
      return void ((this.attrs.for && this.doc.getElementById(this.attrs.for)) || this.querySelector("input"))?.click();
    if (this.tag === "input" && this.type === "checkbox") this.checked = !this.checked;
    if (this.tag === "input" && this.type === "radio") this.checked = true;
    this.doc.act(this, "click");
  }
  submit() {
    this.doc.act(this, "submit");
  }
  requestSubmit() {
    this.doc.act(this, "submit");
  }
  dispatchEvent(e) {
    if (e.type === "click") this.click();
    if (e.type === "submit" || (e.key === "Enter" && e.type === "keydown")) this.doc.act(this.form || this, "submit");
    return true;
  }
}
class Field extends El {
  get value() {
    return this.tag === "select"
      ? ((this.options.find((o) => "selected" in o.attrs) || this.options[0])?.attrs.value ?? "")
      : (this.attrs.value ?? (/^(checkbox|radio)$/.test(this.type) ? "on" : ""));
  }
  set value(v) {
    if (this.tag === "select")
      this.options.forEach((o) => {
        if (o.attrs.value === String(v)) o.attrs.selected = "";
        else delete o.attrs.selected;
      });
    else this.attrs.value = String(v);
  }
  get checked() {
    return "checked" in this.attrs;
  }
  set checked(v) {
    if (v && this.type === "radio")
      this.doc.querySelectorAll(`input[name=${this.name}]`).forEach((o) => delete o.attrs.checked);
    v ? (this.attrs.checked = "") : delete this.attrs.checked;
  }
}
class HTMLInputElement extends Field {
  get value() {
    return super.value;
  }
  set value(v) {
    super.value = v;
  }
  get checked() {
    return super.checked;
  }
  set checked(v) {
    super.checked = v;
  }
}
class HTMLSelectElement extends Field {
  get value() {
    return super.value;
  }
  set value(v) {
    super.value = v;
  }
  get selectedIndex() {
    return Math.max(
      0,
      this.options.findIndex((o) => "selected" in o.attrs),
    );
  }
  set selectedIndex(i) {
    this.options.forEach((o, n) => {
      if (n === +i) o.attrs.selected = "";
      else delete o.attrs.selected;
    });
  }
  get selectedOptions() {
    return this.options.filter((_, n) => n === this.selectedIndex);
  }
}
class HTMLOptionElement extends El {
  get value() {
    return this.attrs.value ?? this.textContent;
  }
  get text() {
    return this.textContent;
  }
  get label() {
    return this.textContent;
  }
  get innerText() {
    return this.textContent;
  }
  get index() {
    return this.closest("select").options.indexOf(this);
  }
  get selected() {
    return this.closest("select").selectedIndex === this.index;
  }
  set selected(v) {
    if (v) this.closest("select").selectedIndex = this.index;
  }
}

function fits(el, sel) {
  const parts = sel.replace(/\s*>\s*/g, " > ").match(/(?:\[[^\]]*\]|[^\s[])+/g) || [];
  const one = (e, s) => {
    const m = s.match(/^(\*|[a-zA-Z][\w-]*)?((?:#[\w-]+|\.[\w-]+|\[[^\]]+\]|:[\w-]+(?:\([^)]*\))?)*)$/);
    if (!m)
      throw new SyntaxError(`Failed to execute 'querySelectorAll' on 'Document': '${sel}' is not a valid selector.`);
    if (m[1] && m[1] !== "*" && m[1].toLowerCase() !== e.tag) return false;
    return (m[2].match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]|:[\w-]+(?:\([^)]*\))?/g) || []).every((p) => {
      if (p[0] === "#") return e.id === p.slice(1);
      if (p[0] === ".") return e.className.split(/\s+/).includes(p.slice(1));
      if (p[0] === ":")
        return p === ":checked"
          ? e.checked
          : p === ":disabled"
            ? e.disabled
            : p.startsWith(":not(")
              ? !one(e, p.slice(5, -1))
              : true;
      const a = p.slice(1, -1).match(/^([\w-]+)(?:([*^$~|]?)=\s*["']?(.*?)["']?)?$/),
        v = e.attrs[a[1]] ?? (a[1] === "type" && e.tag === "button" ? "submit" : undefined);
      if (v === undefined) return false;
      if (a[3] === undefined) return true;
      return a[2] === "*"
        ? v.includes(a[3])
        : a[2] === "^"
          ? v.startsWith(a[3])
          : a[2] === "$"
            ? v.endsWith(a[3])
            : v === a[3];
    });
  };
  const back = (e, i) => {
    if (!one(e, parts[i])) return false;
    if (i === 0) return true;
    if (parts[i - 1] === ">") return !!e.parentElement && back(e.parentElement, i - 2);
    for (let p = e.parentElement; p; p = p.parentElement) if (back(p, i - 1)) return true;
    return false;
  };
  return parts.length > 0 && back(el, parts.length - 1);
}

export function parse(html, url, title) {
  const doc = new El("html");
  const make = (tag, attrs) => {
    const C =
      tag === "input" || tag === "textarea"
        ? HTMLInputElement
        : tag === "select"
          ? HTMLSelectElement
          : tag === "option"
            ? HTMLOptionElement
            : El;
    const e = new C(tag, attrs);
    Object.defineProperty(e, "doc", { value: doc, enumerable: false });
    return e;
  };
  Object.defineProperty(doc, "doc", { value: doc });
  const body = make("body", {});
  body.parentElement = doc;
  doc.childNodes.push(body);
  let at = body;
  for (const m of html.matchAll(/<\/([\w-]+)>|<([\w-]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g)) {
    if (m[4] !== undefined) {
      if (m[4].trim()) at.childNodes.push(new Text(unesc(m[4]).replace(/\s+/g, " ")));
    } else if (m[1]) {
      let e = at;
      while (e !== body && e.tag !== m[1]) e = e.parentElement;
      if (e !== body) at = e.parentElement;
    } else {
      const attrs = Object.fromEntries(
        [...m[3].matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((a) => [a[1], unesc(a[2] ?? "")]),
      );
      const e = make(m[2], attrs);
      e.parentElement = at;
      at.childNodes.push(e);
      if (!VOID.test(m[2])) at = e;
    }
  }
  Object.assign(doc, {
    body,
    url,
    readyState: "complete",
    cookie: "",
    hidden: false,
    visibilityState: "visible",
    activeElement: body,
    act() {},
    hasFocus: () => true,
    createElement: (t) => make(t, {}),
    elementFromPoint: (x, y) =>
      doc.querySelectorAll("*").findLast((e) => {
        const r = e.getBoundingClientRect();
        return r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      }) || body,
  });
  Object.defineProperties(doc, {
    title: { value: title, writable: true },
    documentElement: { value: doc },
    URL: { value: url },
    nodeType: { value: 9 },
    forms: { get: () => doc.querySelectorAll("form") },
    links: { get: () => doc.querySelectorAll("a") },
    scripts: { get: () => [] },
    images: { get: () => [] },
  });
  doc.getElementById = (id) => doc.all().find((e) => e.id === id) || null;
  doc.getElementsByName = (n) => doc.all().filter((e) => e.name === n);
  return doc;
}
export const TYPES = {
  Element: El,
  HTMLElement: El,
  HTMLInputElement,
  HTMLTextAreaElement: HTMLInputElement,
  HTMLSelectElement,
  HTMLOptionElement,
  HTMLButtonElement: El,
  HTMLFormElement: El,
  Event: Ev,
  MouseEvent: Ev,
  PointerEvent: Ev,
  InputEvent: Ev,
  KeyboardEvent: Ev,
  FocusEvent: Ev,
  SubmitEvent: Ev,
  CustomEvent: Ev,
};
