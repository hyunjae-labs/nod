const H = "https://www.harborlight-museum.org";
const E = [
  ["10 January", "Lantern walk on the pier", "Free"],
  ["16 January", "Tides and timber: curator tour", "£8.50"],
  ["23 January", "Knots for beginners", "£12.00"],
  ["6 February", "Storm glass workshop", "£18.00"],
  ["14 February", "Songs from the lightship", "£6.00"],
  ["27 February", "Family model boat day", "Free"],
];
export function page(url) {
  const n = +(new URL(url).searchParams.get("page") || 1);
  return {
    key: "events",
    title: "What's on | Harborlight Museum",
    html: `<main><h1>What's on</h1><ul>${E.slice(3 * n - 3, 3 * n)
      .map((e) => `<li><h3>${e[1]}</h3><p>${e[0]}</p><p>${e[2]}</p></li>`)
      .join(
        "",
      )}</ul>${n === 1 ? `<a href="/whats-on?page=2">Next page</a>` : `<a href="/whats-on">Previous page</a>`}</main>`,
  };
}
export const shots = [[H + "/whats-on"]];
