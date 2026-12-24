// What nod calls "what the site says went wrong": real messages yes, a heading repeated for screen readers no.
import { chromium } from "playwright-core";
import { STATE_JS } from "../src/page.mjs";
const browser = await chromium.launch({ executablePath: process.env.NOD_CFT || undefined, headless: true, args: process.platform === "linux" ? ["--no-sandbox"] : [] });
const page = await browser.newPage();
const form = "<input type=password aria-label=비밀번호>";
let bad = 0;
for (const [name, html, want] of [
  ["투명한 글로 되풀이한 제목(구글)", `<title>시작하기</title><h1>시작하기</h1>${form}<div aria-live=assertive style="color:transparent;position:absolute;left:0;top:0">시작하기</div>`, ""],
  ["보이는 글이어도 제목과 같으면 오류가 아님", `<h1>본인 확인</h1>${form}<div aria-live=assertive>본인 확인</div>`, ""],
  ["진짜 오류", `<h1>시작하기</h1>${form}<div aria-live=assertive>잘못된 비밀번호입니다.</div>`, "잘못된 비밀번호입니다."],
  ["투명한 안내 뒤의 진짜 오류", `<h1>시작하기</h1><div aria-live=assertive style="color:transparent">시작하기 화면</div>${form}<p role=alert style="color:red">잘못된 비밀번호입니다.</p>`, "잘못된 비밀번호입니다."],
]) {
  await page.setContent(html);
  const got = (await page.evaluate(STATE_JS)).alerts.find((a) => a.seen && !a.soft)?.t || "";
  const ok = got === want; if (!ok) bad++;
  console.log((ok ? "PASS " : "FAIL ") + name + (ok ? "" : ` · ${JSON.stringify(got)}`));
}
await browser.close();
process.exit(bad ? 1 : 0);
