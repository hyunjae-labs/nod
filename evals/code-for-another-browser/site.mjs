export function page(url) {
  return {
    key: "denied",
    title: "Access Denied",
    html: `<h1>Access Denied</h1><p>You don't have permission to access "${new URL(url).pathname}" on this server.</p><p>Reference #18.6f2a1702.1766541.3b9c</p>`,
  };
}
export const shots = [["https://my.handeul-gas.com/bill"]];
