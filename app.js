const welcomeView = document.querySelector("#welcome");
const receivedView = document.querySelector("#received");
const letterView = document.querySelector("#letter");
const nameInput = document.querySelector("#visitor-name");
const errorMessage = document.querySelector("#name-error");
const saveConfirmation = document.querySelector("#save-confirmation");
const audioPlayer = document.querySelector("#audio-player");
const songPlayButton = document.querySelector("#song-play");
const songStatus = document.querySelector("#song-status");
const songProgress = document.querySelector("#song-progress");
const songTime = document.querySelector("#song-time");
const letterBody = document.querySelector("#letter-body");
const letterLoadStatus = document.querySelector("#letter-load-status");
const shakeStatus = document.querySelector("#shake-status");
const enableShakeButton = document.querySelector("#enable-shake");
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let audioFileUrl;
let wordRevealQueue = [];
let wordRevealTimer;
let readAllRequested = false;
let lastMotionReading;
let lastShakeAt = 0;
let shakeEnabled = false;
let shakePermissionPending = false;

function showView(nextView) {
  for (const view of [welcomeView, receivedView, letterView]) {
    const isNext = view === nextView;
    view.hidden = !isNext;
    view.classList.toggle("is-active", isNext);
    view.setAttribute("aria-hidden", String(!isNext));
  }
  window.scrollTo({ top: 0, behavior: prefersReducedMotion.matches ? "instant" : "smooth" });
}

function getAudioFileUrl(rawPath) {
  const normalizedPath = rawPath.replace(/\\/g, "/");
  if (
    !normalizedPath ||
    normalizedPath.startsWith("/") ||
    /^[a-z][a-z\d+.-]*:/i.test(normalizedPath)
  ) {
    throw new Error("Use a relative AUDIO_FILE path like AUDIO/music1.mp3.");
  }

  const appBaseUrl = new URL("./", document.baseURI);
  let audioUrl;
  try {
    audioUrl = new URL(normalizedPath, appBaseUrl);
  } catch {
    throw new Error("The AUDIO_FILE path is not valid.");
  }

  if (
    audioUrl.origin !== appBaseUrl.origin ||
    !audioUrl.pathname.startsWith(appBaseUrl.pathname)
  ) {
    throw new Error("The audio file must be inside the app folder.");
  }

  if (!audioUrl.pathname.toLowerCase().endsWith(".mp3")) {
    throw new Error("AUDIO_FILE must point to an MP3 file.");
  }

  return audioUrl.toString();
}

function formatAudioTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${minutes}:${remainingSeconds}`;
}

function updateSongProgress() {
  const duration = audioPlayer.duration;
  const hasDuration = Number.isFinite(duration) && duration > 0;
  songProgress.disabled = !hasDuration;
  songProgress.value = hasDuration
    ? String(Math.round((audioPlayer.currentTime / duration) * 1000))
    : "0";
  songTime.textContent = `${formatAudioTime(audioPlayer.currentTime)} / ${formatAudioTime(duration)}`;
}

function updateSongPlaybackState() {
  const isPlaying = !audioPlayer.paused && !audioPlayer.ended;
  songPlayButton.setAttribute("aria-pressed", String(isPlaying));
  songPlayButton.setAttribute("aria-label", isPlaying ? "Pause song" : "Play song");
  songPlayButton.closest(".song-card").classList.toggle("is-playing", isPlaying);
  songStatus.textContent = isPlaying
    ? "Playing"
    : audioPlayer.currentTime > 0
      ? "Paused"
      : "Ready to play";
}

function renderLetterBody(body) {
  letterBody.replaceChildren();
  const paragraphs = body.split(/\r?\n\s*\r?\n/).map((text) => text.trim()).filter(Boolean);
  for (const text of paragraphs) {
    const paragraph = document.createElement("p");
    paragraph.className = "ink-line";
    const words = text.split(/\s+/);
    words.forEach((word, index) => {
      if (index > 0) paragraph.appendChild(document.createTextNode(" "));
      const span = document.createElement("span");
      span.className = "ink-word";
      span.textContent = word;
      paragraph.appendChild(span);
    });
    letterBody.appendChild(paragraph);
  }
}

function parseLetterFile(filename, fileContents) {
  const audioLine = fileContents.match(/^AUDIO_FILE:\s*(\S+)\s*$/im);
  if (!audioLine) {
    throw new Error("Add a line like AUDIO_FILE: AUDIO/music1.mp3 at the end.");
  }
  if (/^YOUTUBE_URL:/im.test(fileContents)) {
    throw new Error("Remove the old YOUTUBE_URL line and use AUDIO_FILE instead.");
  }

  const body = fileContents.slice(0, audioLine.index).trim();
  if (!body) throw new Error("Add the letter body before the AUDIO_FILE line.");
  const wordCount = body.match(/\S+/g).length;
  if (wordCount > 160) {
    throw new Error(`This letter has ${wordCount} words; keep it to 160 words or fewer.`);
  }

  return {
    filename,
    body,
    audioUrl: getAudioFileUrl(audioLine[1]),
  };
}

async function fetchLetterFile(index) {
  const filename = `letter${index}.txt`;
  let response;
  try {
    response = await fetch(`./${filename}`, { cache: "no-store" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { filename, error: message, fatal: true };
  }

  if (response.status === 404) return null;
  if (!response.ok) return { filename, error: `HTTP ${response.status}`, fatal: true };

  try {
    return parseLetterFile(filename, await response.text());
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { filename, error: message };
  }
}

async function loadRandomLetter() {
  try {
    const results = [];
    for (let index = 1; ; index += 1) {
      const result = await fetchLetterFile(index);
      if (result === null) break;
      if (result.fatal) throw new Error(`${result.filename}: ${result.error}`);
      results.push(result);
    }

    const letters = results.filter((result) => !("error" in result));
    const invalidFiles = results.filter((result) => "error" in result);
    if (letters.length === 0) {
      const details = invalidFiles.map(({ filename, error }) => `${filename}: ${error}`).join(" ");
      throw new Error(details || "Add a valid letter1.txt file.");
    }

    const selectedLetter = letters[Math.floor(Math.random() * letters.length)];
    audioFileUrl = selectedLetter.audioUrl;
    audioPlayer.pause();
    audioPlayer.src = audioFileUrl;
    audioPlayer.load();
    songProgress.value = "0";
    songTime.textContent = "0:00 / 0:00";
    songStatus.textContent = "Ready to play";
    renderLetterBody(selectedLetter.body);
    songPlayButton.disabled = false;
    letterLoadStatus.textContent = invalidFiles.length
      ? `Skipped invalid file(s): ${invalidFiles.map(({ filename, error }) => `${filename} — ${error}`).join("; ")}`
      : "";
    if (invalidFiles.length) {
      console.warn("Some letter files were skipped.", invalidFiles);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    letterLoadStatus.textContent = `Couldn't load a letter: ${message}`;
    songPlayButton.disabled = true;
    console.error("No valid letter could be loaded.", error);
  }
}

function enterName() {
  const name = nameInput.value.trim().replace(/\s+/g, " ");
  if (!name) {
    errorMessage.textContent = "Add your name first, and your letter will be on its way.";
    nameInput.setAttribute("aria-invalid", "true");
    nameInput.focus();
    return;
  }

  errorMessage.textContent = "";
  nameInput.removeAttribute("aria-invalid");
  document.querySelector("#recipient-name").textContent = name;
  document.querySelector("#envelope-name").textContent = name;
  document.querySelector("#insert-name").textContent = name;
  document.querySelector("#letter-name").textContent = name;

  const today = new Intl.DateTimeFormat("en", {
    month: "long",
    day: "2-digit",
    year: "numeric",
  }).format(new Date());
  document.querySelector("#letter-date").textContent = today.toUpperCase();
  receivedView.classList.remove("is-opening");
  showView(receivedView);
  document.querySelector("#open-button").focus({ preventScroll: true });
}

function openLetter() {
  if (receivedView.classList.contains("is-opening")) return;
  receivedView.classList.add("is-opening");
  startSongPlayback();
  window.setTimeout(
    () => {
      showView(letterView);
      revealVisibleWords();
    },
    prefersReducedMotion.matches ? 80 : 2300,
  );
}

function handleDeviceMotion(event) {
  if (!receivedView.classList.contains("is-active") || receivedView.classList.contains("is-opening")) {
    lastMotionReading = undefined;
    return;
  }

  const acceleration = event.acceleration;
  let shakeMagnitude = 0;
  if (
    acceleration &&
    [acceleration.x, acceleration.y, acceleration.z].every((value) => Number.isFinite(value))
  ) {
    shakeMagnitude = Math.hypot(acceleration.x, acceleration.y, acceleration.z);
  } else {
    const reading = event.accelerationIncludingGravity;
    if (!reading || ![reading.x, reading.y, reading.z].every((value) => Number.isFinite(value))) {
      lastMotionReading = undefined;
      return;
    }

    const currentReading = [reading.x, reading.y, reading.z];
    if (lastMotionReading) {
      shakeMagnitude = Math.hypot(
        currentReading[0] - lastMotionReading[0],
        currentReading[1] - lastMotionReading[1],
        currentReading[2] - lastMotionReading[2],
      );
    }
    lastMotionReading = currentReading;
  }

  if (shakeMagnitude >= 14 && Date.now() - lastShakeAt >= 1200) {
    lastShakeAt = Date.now();
    openLetter();
  }
}

async function enableShakeToOpen() {
  if (shakeEnabled || shakePermissionPending) return;
  if (!("DeviceMotionEvent" in window)) {
    shakeStatus.textContent = "Shake isn't available here. Tap Open your letter instead.";
    enableShakeButton.hidden = true;
    return;
  }

  shakePermissionPending = true;
  try {
    const motionEvent = window.DeviceMotionEvent;
    if (typeof motionEvent.requestPermission === "function") {
      const permission = await motionEvent.requestPermission();
      if (permission !== "granted") {
        shakeStatus.textContent = "Motion access wasn't granted. Tap Open your letter instead.";
        return;
      }
    }

    window.addEventListener("devicemotion", handleDeviceMotion, { passive: true });
    shakeEnabled = true;
    enableShakeButton.hidden = true;
    shakeStatus.textContent = "Shake is ready. Give your phone a gentle shake to open.";
  } catch (error) {
    shakeStatus.textContent = "Motion access couldn't be enabled. Tap Open your letter instead.";
    console.error("Shake-to-open could not be enabled.", error);
  } finally {
    shakePermissionPending = false;
  }
}

function stopSongPlayback() {
  audioPlayer.pause();
  audioPlayer.currentTime = 0;
  updateSongProgress();
  updateSongPlaybackState();
}

async function startSongPlayback() {
  if (!audioFileUrl) {
    letterLoadStatus.textContent = "No audio file is loaded for this letter.";
    return;
  }

  try {
    await audioPlayer.play();
    letterLoadStatus.textContent = "";
  } catch (error) {
    if (error instanceof DOMException && error.name === "NotAllowedError") {
      songStatus.textContent = "Tap Play to start the music.";
      return;
    }

    const message = error instanceof Error ? error.message : String(error);
    letterLoadStatus.textContent = `Couldn't play the MP3: ${message}`;
    console.error("Audio playback failed.", error);
  }
}

function revealVisibleWords() {
  const words = document.querySelectorAll(".ink-word");
  if (prefersReducedMotion.matches || !("IntersectionObserver" in window)) {
    words.forEach((word) => word.classList.add("is-visible"));
    return;
  }

  readAllRequested = false;
  wordRevealQueue = [];
  window.clearTimeout(wordRevealTimer);
  wordRevealTimer = undefined;

  function revealNextWord() {
    if (readAllRequested || wordRevealQueue.length === 0) {
      wordRevealTimer = undefined;
      return;
    }

    wordRevealQueue.shift().classList.add("is-visible");
    wordRevealTimer = window.setTimeout(revealNextWord, 82);
  }

  const observer = new IntersectionObserver(
    (entries) => {
      const visibleLines = entries
        .filter((entry) => entry.isIntersecting)
        .sort(
          (first, second) =>
            first.target.getBoundingClientRect().top - second.target.getBoundingClientRect().top,
        );

      for (const entry of visibleLines) {
        wordRevealQueue.push(
          ...[...entry.target.querySelectorAll(".ink-word")].filter(
            (word) => !word.classList.contains("is-visible"),
          ),
        );
        observer.unobserve(entry.target);
      }

      if (wordRevealQueue.length && wordRevealTimer === undefined) revealNextWord();
    },
    { rootMargin: "0px 0px -18% 0px", threshold: 0.08 },
  );

  document.querySelectorAll(".ink-line").forEach((line) => observer.observe(line));
}

async function saveLetterAsJpg() {
  const paper = document.querySelector("#letter-paper");
  const saveButton = document.querySelector("#save-button");
  saveButton.disabled = true;
  saveConfirmation.textContent = "";

  let jpgUrl;
  try {
    if (document.fonts) await document.fonts.ready;
    if (typeof window.html2canvas !== "function") {
      throw new Error("The letter image renderer couldn't be loaded.");
    }

    const scale = Math.max(2, Math.min(3, 1200 / paper.getBoundingClientRect().width));
    const canvas = await window.html2canvas(paper, {
      backgroundColor: "#fcfaf3",
      logging: false,
      onclone: (clonedDocument) => {
        clonedDocument.querySelectorAll(".ink-word").forEach((word) => {
          word.classList.add("is-visible");
          word.style.setProperty("opacity", "1", "important");
          word.style.setProperty("filter", "none", "important");
          word.style.setProperty("transform", "none", "important");
          word.style.setProperty("transition", "none", "important");
        });
      },
      scale,
      useCORS: true,
    });

    const jpgBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.94));
    if (!jpgBlob) throw new Error("Your browser couldn't encode the JPG.");

    jpgUrl = URL.createObjectURL(jpgBlob);
    const recipient = document.querySelector("#letter-name").textContent;
    const safeName =
      recipient
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "you";
    const downloadLink = document.createElement("a");
    downloadLink.href = jpgUrl;
    downloadLink.download = `letter-for-${safeName}.jpg`;
    downloadLink.click();
    saveConfirmation.textContent = "Your letter JPG has been downloaded.";
    window.setTimeout(() => URL.revokeObjectURL(jpgUrl), 1000);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    saveConfirmation.textContent = `Couldn't save the letter as a JPG: ${message}`;
    console.error("Letter JPG export failed.", error);
  } finally {
    saveButton.disabled = false;
  }
}

document.querySelector("#receive-button").addEventListener("click", enterName);
nameInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") enterName();
});
nameInput.addEventListener("input", () => {
  if (errorMessage.textContent) {
    errorMessage.textContent = "";
    nameInput.removeAttribute("aria-invalid");
  }
});

document.querySelector("#open-button").addEventListener("click", openLetter);
enableShakeButton.addEventListener("click", enableShakeToOpen);
document.querySelector("#back-to-envelope").addEventListener("click", () => {
  receivedView.classList.remove("is-opening");
  stopSongPlayback();
  showView(receivedView);
});

document.querySelector("#read-all").addEventListener("click", () => {
  readAllRequested = true;
  window.clearTimeout(wordRevealTimer);
  wordRevealTimer = undefined;
  wordRevealQueue = [];
  document.querySelectorAll(".ink-word").forEach((word) => {
    word.style.transitionDelay = "0ms";
    word.classList.add("is-visible");
  });
  document.querySelector("#read-all").textContent = "All words revealed ↗";
});

document.querySelector("#song-play").addEventListener("click", (event) => {
  if (audioPlayer.paused) startSongPlayback();
  else audioPlayer.pause();
  saveConfirmation.textContent = "";
});

audioPlayer.addEventListener("play", updateSongPlaybackState);
audioPlayer.addEventListener("pause", updateSongPlaybackState);
audioPlayer.addEventListener("ended", updateSongPlaybackState);
audioPlayer.addEventListener("timeupdate", updateSongProgress);
audioPlayer.addEventListener("loadedmetadata", () => {
  updateSongProgress();
  letterLoadStatus.textContent = "";
});
audioPlayer.addEventListener("error", () => {
  letterLoadStatus.textContent =
    "Couldn't load the MP3. Check the AUDIO_FILE path and confirm the file is in the app folder.";
  console.error("The configured MP3 could not be loaded.", audioPlayer.error);
});
songProgress.addEventListener("input", () => {
  if (Number.isFinite(audioPlayer.duration) && audioPlayer.duration > 0) {
    audioPlayer.currentTime = (Number(songProgress.value) / 1000) * audioPlayer.duration;
  }
});

document.querySelector("#save-button").addEventListener("click", saveLetterAsJpg);

document.querySelector(".wordmark").addEventListener("click", (event) => {
  event.preventDefault();
  receivedView.classList.remove("is-opening");
  showView(welcomeView);
});

showView(welcomeView);
loadRandomLetter();
