// 画面のコードを Node だけで動かすための、最小限の DOM の代用品。使う機能だけを持つ。
class El {
  constructor(tag) { Object.assign(this, { tag, kids: [], parent: null, attrs: {}, on: {}, dataset: {}, hidden: false, disabled: false, checked: false, value: "", className: "" }); }
  get classList() { return { toggle() {}, add() {}, remove() {} }; }
  setAttribute(k, v) { this.attrs[k] = v; if (["hidden", "disabled", "checked"].includes(k)) this[k] = true; }
  append(...kids) { for (const k of kids) { if (k instanceof El) k.parent = this; this.kids.push(k); } }
  replaceChildren(...kids) { this.kids = []; this.append(...kids); }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter((k) => k !== this); this.parent = null; }
  get textContent() { return this.kids.map((k) => (k instanceof El ? k.textContent : String(k))).join(""); }
  set textContent(text) { this.replaceChildren(text); }
  all() { return this.kids.filter((k) => k instanceof El).flatMap((k) => [k, ...k.all()]); }
  querySelectorAll(tag) { return this.all().filter((e) => e.tag === tag); }
  contains(x) { for (; x; x = x.parent) if (x === this) return true; return false; }
  addEventListener(type, f) { (this.on[type] ??= []).push(f); }
  fire(type) { for (let e = this; e; e = e.parent) for (const f of e.on[type] ?? []) f({ type, target: this }); }
  // 本物と同じく、focusout の時点では移り先がまだ決まっていない（activeElement は body）
  focus() {
    const from = document.activeElement; if (from === this) return;
    document.activeElement = document.body; from.fire("focusout"); document.activeElement = this;
  }
  blur() { document.body.focus(); }
  type(text) { this.value = text; this.fire("input"); }
}

const body = new El("body");
globalThis.document = {
  body, activeElement: body, querySelector: () => null, getElementById: () => new El("div"),
  createElement: (tag) => (tag === "template" ? { content: { firstElementChild: new El("svg") } } : new El(tag)),
};
globalThis.window = {};
globalThis.location = { protocol: "https:", host: "dice.test", href: "https://dice.test/" };
globalThis.addEventListener = () => {};
export const element = (tag) => new El(tag);
