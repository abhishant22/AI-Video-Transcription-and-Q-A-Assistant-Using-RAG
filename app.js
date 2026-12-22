import { analyzeVideo, uploadVideo, askQuestion } from "./api.js";

const $ = (id) => document.getElementById(id);
let session = null, isSample = false, timer;

// cover title: letters rise one by one
const title = document.querySelector(".title");
title.replaceChildren(...[...title.textContent].map((c, i) => {
  const s = document.createElement("span");
  s.textContent = c; s.style.setProperty("--i", i); s.setAttribute("aria-hidden", "true");
  return s;
}));

const file = $("file"), drop = $("drop");
const emptyLabel = $("filename").textContent;
const showFile = () => $("filename").textContent = file.files[0]?.name ?? emptyLabel;
file.onchange = () => { $("source").value = ""; showFile(); };
$("source").oninput = () => { file.value = ""; showFile(); };
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = (e) => {
  e.preventDefault(); drop.classList.remove("over");
  if (e.dataTransfer.files.length) { file.files = e.dataTransfer.files; file.onchange(); }
};

function waiting(on) {
  $("wait").hidden = !on;
  $("form").querySelector(".go").disabled = on;
  clearInterval(timer);
  if (!on) return;
  const start = Date.now();
  const tick = () => {
    const s = Math.floor((Date.now() - start) / 1000);
    $("timer").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    $("waitnote").textContent = s < 60 ? "listening to your video…" : "long videos take a while, keep this tab open";
  };
  tick(); timer = setInterval(tick, 1000);
  $("wait").scrollIntoView();
}

// The model replies in Markdown. This draws headings, lists and bold text
// using text nodes only, so nothing in a reply can run as HTML.
function render(el, text) {
  el.replaceChildren(...String(text).trim().split("\n").map((raw) => {
    const line = document.createElement("div");
    let body = raw.trim();
    if (!body) { line.className = "gap"; return line; }
    const bullet = body.match(/^([-*•]|\d+[.)])\s+/);
    if (/^#{1,6}\s/.test(body)) { line.className = "sub"; body = body.replace(/^#+\s*/, ""); }
    else if (bullet) {
      line.className = "item";
      line.dataset.mark = /\d/.test(bullet[1]) ? bullet[1] : "•";
      line.style.marginLeft = Math.min(raw.search(/\S/), 8) * 6 + "px";
      body = body.slice(bullet[0].length);
    }
    body.split(/\*\*(.+?)\*\*/).forEach((part, i) => {
      const node = i % 2 ? document.createElement("strong") : document.createTextNode("");
      node.textContent = part;
      line.append(node);
    });
    return line;
  }));
}

function show(data) {
  session = data.analysis_id ?? null;
  $("vtitle").textContent = String(data.title || "Your notes").replace(/^[#*"\s]+|[*"\s]+$/g, "");
  render($("summary"), data.summary || "No summary returned.");
  render($("actions"), data.action_items || "None found");
  render($("decisions"), data.key_decisions || "None found");
  render($("questions"), data.open_questions || "None found");
  $("transcript").textContent = data.transcript || "No transcript returned.";
  $("log").replaceChildren();
  $("flag").hidden = !isSample;
  $("results").hidden = $("nav").hidden = false;
  $("notes").scrollIntoView();
}

$("form").onsubmit = async (e) => {
  e.preventDefault();
  // Windows "Copy as path" wraps the path in quotes
  const source = $("source").value.trim().replace(/^["']|["']$/g, "");
  $("error").textContent = "";
  const picked = file.files[0];
  if (!source && !picked) return void ($("error").textContent = "Paste a link or choose a file first.");
  $("results").hidden = $("nav").hidden = true;
  waiting(true);
  try {
    const data = await analyzeVideo(picked ? await uploadVideo(picked) : source, $("language").value);
    isSample = false; waiting(false); show(data);
  } catch (err) {
    waiting(false);
    $("error").textContent = err instanceof TypeError ? "Couldn't reach the server. Check that your API is running." : err.message;
    $("start").scrollIntoView();
  }
};

function say(who, text) {
  const p = document.createElement("div");
  p.className = "msg " + who; p.textContent = text;
  $("log").append(p);
  p.scrollIntoView({ block: "nearest" });
  return p;
}

let busy = false;
async function ask(question) {
  if (!question || busy) return;
  busy = true; $("chat").querySelector("button").disabled = true;
  say("you", question);
  const reply = say("bot", "Thinking…"), log = $("log");
  try {
    const text = isSample
      ? "This is the sample, so there's no real video to search. Transcribe your own to get answers."
      : (await askQuestion(session, question)).answer;
    if (reply.parentNode === log) render(reply, text || "The server sent an empty answer.");
  } catch (err) {
    reply.textContent = "Couldn't get an answer. " + err.message;
  }
  busy = false; $("chat").querySelector("button").disabled = false;
}

$("chat").onsubmit = (e) => { e.preventDefault(); if (busy) return; const q = $("q").value.trim(); $("q").value = ""; ask(q); };
$("chips").onclick = (e) => { if (e.target.tagName === "BUTTON") ask(e.target.textContent); };

$("copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("transcript").textContent); $("copy").textContent = "Copied"; }
  catch { $("copy").textContent = "Couldn't copy"; }
  setTimeout(() => $("copy").textContent = "Copy", 1500);
};
$("download").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([$("transcript").textContent], { type: "text/plain" }));
  a.download = "transcript.txt"; a.click();
  URL.revokeObjectURL(a.href);
};
$("again").onclick = () => { $("form").reset(); showFile(); $("start").scrollIntoView(); };

$("sample").onclick = () => {
  isSample = true;
  show({
    title: "Sample: weekly product sync",
    summary: "The team reviewed the beta launch. Sign-ups are healthy, but several testers got stuck on the upload step.\n\nThe group agreed to fix uploads before adding new features.",
    action_items: "- **Priya** to rewrite the upload error messages\n- **Sam** to test large files by Friday",
    key_decisions: "- Delay the sharing feature by one sprint",
    open_questions: "- Should there be a file size limit?",
    transcript: "Alex: Let's start with the beta numbers.\nPriya: Sign-ups look good, but people are getting stuck on upload.\nSam: I can test bigger files this week.",
  });
};
