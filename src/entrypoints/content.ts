export default defineContentScript({
  matches: ["<all_urls>"],
  runAt: "document_idle",
  main() {
    document.documentElement.dataset.glean = "ready";
    if (import.meta.env.MODE === "test") testRelay();
  },
});

/** Test builds only: lets end-to-end tests talk to the background from page script. */
function testRelay() {
  addEventListener("message", async (e) => {
    if (e.source !== window || !e.data?.gleanTest) return;
    const res = await browser.runtime.sendMessage(e.data.req);
    postMessage({ gleanTestReply: e.data.gleanTest, res }, "*");
  });
}
