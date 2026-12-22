// Every call to your FastAPI backend (api.py) lives here.
async function send(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : `The server returned ${res.status} for ${path}.`);
  }
  return res.json();
}

const post = (path, body) =>
  send(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export async function analyzeVideo(source, language) {
  const { job_id } = await post("/api/jobs", { source, language });
  for (;;) {
    await new Promise((r) => setTimeout(r, 3000));
    const job = await send(`/api/jobs/${job_id}`);
    if (job.status === "done") return job.result;
    if (job.status === "error") throw new Error(job.detail);
  }
}

export async function uploadVideo(file) {
  const { path } = await send(`/api/upload?filename=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
  return path;
}

export const askQuestion = (analysisId, question) => post("/api/chat", { analysis_id: analysisId, question });
