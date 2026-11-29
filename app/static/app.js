const $ = (id) => document.getElementById(id);
let currentId = null,
  rows = [],
  stream = null,
  recorder = null,
  recording = false,
  started = 0,
  timer = null,
  pending = Promise.resolve(),
  generation = 0,
  finishing = false,
  chunkTimer = null;
function notify(message) {
  const t = $("toast");
  t.textContent = message;
  t.classList.add("show");
  clearTimeout(t.timeout);
  t.timeout = setTimeout(() => t.classList.remove("show"), 3500);
}
async function api(url, options = {}) {
  const r = await fetch(url, options);
  if (!r.ok) {
    let e;
    try {
      e = (await r.json()).detail;
    } catch {}
    throw new Error(e || `Request failed (${r.status})`);
  }
  return r.status === 204 ? null : r.json();
}
function wordCount() {
  const value = $("text").value.trim();
  $("word-count").textContent =
    `${value ? value.split(/\s+/).length : 0} WORDS`;
}
function escapeHTML(value) {
  const d = document.createElement("div");
  d.textContent = value;
  return d.innerHTML;
}
function render() {
  const q = $("search").value.toLocaleLowerCase();
  const filtered = rows.filter((x) =>
    (x.title + " " + x.text).toLocaleLowerCase().includes(q),
  );
  $("total").textContent = rows.length;
  $("side-count").textContent = rows.length;
  $("items").innerHTML = filtered.length
    ? filtered
        .map(
          (x) =>
            `<article class="item"><div class="item-icon">▤</div><div class="item-body"><strong>${escapeHTML(x.title)}</strong><p>${escapeHTML(x.text)}</p></div><span class="item-date">${new Date(x.updated_at.endsWith("Z") || x.updated_at.includes("+") ? x.updated_at : x.updated_at + "Z").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span><button data-open="${x.id}" aria-label="Open transcript">Open ↗</button><button data-delete="${x.id}" aria-label="Delete transcript">Delete</button></article>`,
        )
        .join("")
    : `<div class="empty">${rows.length ? "No matching transcripts." : "Your library is waiting for its first thought."}</div>`;
}
async function refresh() {
  try {
    rows = await api("/api/transcripts");
    render();
  } catch (e) {
    notify(e.message);
  }
}
function reset() {
  currentId = null;
  $("title").value = "";
  $("text").value = "";
  $("language").textContent = "AUTO-DETECT LANGUAGE";
  wordCount();
}
$("items").addEventListener("click", async (e) => {
  const open = e.target.dataset.open,
    del = e.target.dataset.delete;
  if (open) {
    if (recording || finishing) {
      notify("Wait for recording and processing to finish.");
      return;
    }
    const row = rows.find((x) => x.id === Number(open));
    if (row) {
      currentId = row.id;
      $("title").value = row.title;
      $("text").value = row.text;
      wordCount();
      location.hash = "studio";
    }
  }
  if (del && confirm("Delete this transcript permanently?")) {
    try {
      await api("/api/transcripts/" + del, { method: "DELETE" });
      if (currentId === Number(del)) reset();
      await refresh();
      notify("Transcript deleted.");
    } catch (err) {
      notify(err.message);
    }
  }
});
$("save").onclick = async () => {
  if (recording || finishing) {
    notify("Wait for recording and processing to finish before saving.");
    return;
  }
  const text = $("text").value.trim(),
    title = $("title").value.trim() || text.slice(0, 60);
  if (!text) {
    notify("Add some words before saving.");
    return;
  }
  try {
    const row = await api(
      "/api/transcripts" + (currentId ? "/" + currentId : ""),
      {
        method: currentId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, text }),
      },
    );
    currentId = row.id;
    $("title").value = row.title;
    await refresh();
    notify("Transcript saved.");
  } catch (e) {
    notify(e.message);
  }
};
$("new").onclick = () => {
  if (recording || finishing) {
    notify("Wait for recording and processing to finish.");
    return;
  }
  if (
    ($("text").value || $("title").value) &&
    !confirm("Start a new transcript? Unsaved changes will be lost.")
  )
    return;
  reset();
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("text").value);
    notify("Copied to clipboard.");
  } catch {
    notify("Copy failed. Select the text and copy it manually.");
  }
};
$("text").addEventListener("input", wordCount);
$("search").addEventListener("input", render);
function clock() {
  let s = Math.floor((Date.now() - started) / 1000);
  $("timer").textContent =
    `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
function enqueue(blob, token) {
  if (!blob.size) return;
  pending = pending
    .then(async () => {
      const form = new FormData();
      form.append("audio", blob, "chunk.webm");
      const result = await api("/api/transcribe", {
        method: "POST",
        body: form,
      });
      if (token !== generation) return;
      if (result.text) {
        const el = $("text");
        el.value += (el.value.trim() ? " " : "") + result.text;
        wordCount();
        $("language").textContent =
          `DETECTED: ${result.language.toUpperCase()}`;
      }
    })
    .catch((e) => notify(e.message));
}
function chunk(token) {
  if (!recording || token !== generation) return;
  let parts = [];
  try {
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data);
    };
    recorder.onstop = () => {
      enqueue(
        new Blob(parts, { type: recorder.mimeType || "audio/webm" }),
        token,
      );
      if (recording && token === generation) chunk(token);
      else {
        stream?.getTracks().forEach((t) => t.stop());
        stream = null;
        pending.then(() => {
          if (!recording) {
            finishing = false;
            $("record-status").textContent = "READY";
            $("record-hint").textContent =
              "Hindi, English, or a little of both.";
          }
        });
      }
    };
    recorder.start();
    chunkTimer = setTimeout(() => {
      if (recorder && recorder.state === "recording") recorder.stop();
    }, 5000);
  } catch (e) {
    recording = false;
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    document.body.classList.remove("recording");
    notify("Recording could not start: " + e.message);
  }
}
$("record").onclick = async () => {
  if (recording) {
    recording = false;
    finishing = true;
    clearTimeout(chunkTimer);
    clearInterval(timer);
    document.body.classList.remove("recording");
    $("record").setAttribute("aria-label", "Start recording");
    $("record-label").textContent = "Tap to start speaking";
    $("record-status").textContent = "PROCESSING";
    $("record-hint").textContent = "Finishing your last audio chunk…";
    if (recorder && recorder.state === "recording") recorder.stop();
    return;
  }
  if (stream || finishing) {
    notify("Please wait while the recording finishes.");
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    notify("Recording requires a supported browser and HTTPS (or localhost).");
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recording = true;
    generation++;
    started = Date.now();
    clock();
    timer = setInterval(clock, 1000);
    document.body.classList.add("recording");
    $("record").setAttribute("aria-label", "Stop recording");
    $("record-label").textContent = "Listening to you";
    $("record-hint").textContent =
      "Tap again to stop. Words arrive every few seconds.";
    $("record-status").textContent = "RECORDING";
    chunk(generation);
  } catch (e) {
    notify("Microphone access was denied or unavailable.");
  }
};
api("/api/health")
  .then(() => ($("connection").textContent = "Service connected"))
  .catch(() => {
    $("connection").textContent = "Service unavailable";
    document.querySelector(".status-dot").style.background = "#e58a78";
  });
refresh();
