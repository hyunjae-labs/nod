// node common/shots.mjs <case> : what each page of the case shows, for shots.py
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { parse } from "./dom.mjs";

const site = await import(pathToFileURL(resolve(process.argv[2], "site.mjs")));
// what goes into the boxes for the pictures "-part" (the first box) and "-filled" (all of them)
const FILL = { uid: "gildong90", upw: "xxxxxxxxxxxx", mail: "mina.park@fernhollowmail.net", ...site.fill };
const GAP = "      ";

function box(e) {
  if (e.type === "checkbox") return ["check", e.checked ? "V" : ""];
  if (e.tag === "select")
    return ["box", e.querySelectorAll("option").find((o) => o.getAttribute("value") === e.value)?.innerText || ""];
  return ["box", e.type === "password" ? "•".repeat(e.value.length) : e.value || e.placeholder];
}

function rowsOf(doc, picture) {
  const rows = [];
  const walk = (e) => {
    if (!e.shown) return;
    if (/^(input|select)$/.test(e.tag)) rows.push(box(e));
    else if (e.tag === "tr") rows.push(["tr", e.children.map((cell) => cell.innerText).join(GAP)]);
    else if (/^(h1|h2|p|li|button|a|label)$/.test(e.tag) && !e.querySelector("input,select,button,a"))
      rows.push([(e.closest(".layer") ? "layer-" : "") + e.tag, e.innerText.replace(/\s*\n\s*/g, GAP)]);
    else e.children.forEach(walk);
  };
  walk(doc.body);
  if (picture)
    rows.splice(
      rows.findIndex(([kind]) => kind === "box"),
      0,
      ["picture", picture],
    );
  return rows;
}

const list = site.shots.flatMap(([url, state = {}, tab = { at: "" }]) => {
  const page = site.page(url, state, tab);
  const picture = (suffix, change) => {
    const doc = parse(page.html, url, page.title);
    change?.(doc);
    return { key: page.key + suffix, url: page.url || url, title: page.title, rows: rowsOf(doc, page.picture) };
  };
  const boxesOf = (doc) => doc.querySelectorAll("input,select").filter((e) => e.type !== "checkbox");
  const boxes = boxesOf(parse(page.html, url, page.title));

  const pictures = [picture("")];
  if (boxes.length > 1 && FILL[boxes[0].id])
    pictures.push(picture("-part", (doc) => (doc.getElementById(boxes[0].id).value = FILL[boxes[0].id])));
  if (boxes.length && boxes.every((e) => FILL[e.id]))
    pictures.push(
      picture("-filled", (doc) => {
        for (const e of boxesOf(doc)) e.value = FILL[e.id];
        for (const e of doc.querySelectorAll("input")) if (e.type === "checkbox") e.checked = true;
        doc.getElementById("notice")?.remove();
      }),
    );
  return pictures;
});
console.log(JSON.stringify(list));
