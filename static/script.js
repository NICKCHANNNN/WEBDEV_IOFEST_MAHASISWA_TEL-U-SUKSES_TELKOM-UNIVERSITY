// ===== GLOBAL VARIABLES =====
let socket;
let currentInterviewData = {};
let currentQuestion = null;
let currentCVAnalysis = null;
let selectedJobId = null;
let sessionId = null;

// Webcam & Audio Variables
let localStream = null;
let mediaRecorder = null;
let audioChunks = [];
let recordingStartTime = null;
let recordingTimer = null;
let isRecording = false;
let isMicEnabled = false;

// Face recognition state
let faceStream = null;
let faceReferenceUploaded = false;
let faceRecognitionPassed = false;

// Audio enhancement variables
let speechRecognition = null;
let durationInterval = null;
let audioContext = null;
let analyser = null;
let waveformAnimFrame = null;

// ===== HELPER: Stop Face Camera =====
function stopFaceCamera() {
  if (faceStream) {
    faceStream.getTracks().forEach(t => t.stop());
    faceStream = null;
  }
  const video = document.getElementById("face-video");
  if (video) {
    video.srcObject = null;
    video.style.display = "none";
  }
}

// ===== STEP PROGRESS BAR =====
function setActiveStep(step) {
  for (let i = 1; i <= 5; i++) {
    const circle = document.getElementById(`step-circle-${i}`);
    const label = document.getElementById(`step-label-${i}`);
    if (!circle || !label) continue;

    circle.classList.remove('active', 'done');
    label.classList.remove('active', 'done');

    if (i < step) {
      circle.classList.add('done');
      circle.innerHTML = '<i class="fas fa-check" style="font-size:12px;"></i>';
      label.classList.add('done');
    } else if (i === step) {
      circle.classList.add('active');
      circle.innerHTML = i;
      label.classList.add('active');
    } else {
      circle.innerHTML = i;
    }
  }

  for (let i = 1; i <= 4; i++) {
    const line = document.getElementById(`step-line-${i}`);
    if (!line) continue;
    if (i < step) {
      line.classList.add('done');
    } else {
      line.classList.remove('done');
    }
  }

  const progressBar = document.getElementById('step-progress-bar');
  if (progressBar) {
    progressBar.style.display = (step > 5) ? 'none' : 'block';
  }
}

// ===== INITIALIZATION =====
document.addEventListener("DOMContentLoaded", function () {
  initializeSocket();
  setupEventListeners();
  setupCharacterCounter();
  sessionId = generateSessionId();
  setActiveStep(1);
});

function generateSessionId() {
  return "session_" + Date.now() + "_" + Math.random().toString(36).substr(2, 9);
}

function initializeSocket() {
  socket = io();

  socket.on("connect", () => {
    console.log("Connected to Python Flask server");
  });

  socket.on("interview-started", (data) => {
    console.log("Interview started:", data);
    startInterview(data);
  });

  socket.on("next-question", (questionData) => {
    console.log("Next question:", questionData);
    hideTypingIndicator();
    displayNextQuestion(questionData);
  });

  socket.on("answer-evaluated", (evaluation) => {
    console.log("Answer evaluated:", evaluation);
    displayAnswerEvaluation(evaluation);
  });

  socket.on("interview-completed", (summary) => {
    console.log("Interview completed:", summary);
    showInterviewResults(summary);
  });

  socket.on("error", (error) => {
    console.error("Socket error:", error);
    showError(error.message);
  });
}

// ===== SETUP EVENT LISTENERS =====
function setupEventListeners() {
  // CV Upload
  const cvUploadForm = document.getElementById("cv-upload-form");
  if (cvUploadForm) {
    cvUploadForm.addEventListener("submit", async function (e) {
      e.preventDefault();
      await handleCVUpload();
    });
  }

  // CV Analysis to Jobs
  const findJobsBtn = document.getElementById("find-jobs-btn");
  if (findJobsBtn) {
    findJobsBtn.addEventListener("click", getRecommendedJobs);
  }

  // Back to face from CV analysis
  const backToFaceBtn = document.getElementById("back-to-face-btn");
  if (backToFaceBtn) {
    backToFaceBtn.addEventListener("click", function () {
      document.getElementById("cv-analysis-section").classList.add("hidden");
      document.getElementById("face-recognition-section").classList.remove("hidden");
      setActiveStep(2);
    });
  }

  // Start Interview
  const startInterviewBtn = document.getElementById("start-interview-btn");
  if (startInterviewBtn) {
    startInterviewBtn.addEventListener("click", startInterviewFromJob);
  }

  // Submit answer
  const submitAnswerBtn = document.getElementById("submit-answer-btn");
  if (submitAnswerBtn) {
    submitAnswerBtn.addEventListener("click", submitAnswer);
  }

  // Restart interview
  const restartInterviewBtn = document.getElementById("restart-interview-btn");
  if (restartInterviewBtn) {
    restartInterviewBtn.addEventListener("click", restartInterview);
  }

  // Download results
  const downloadResultsBtn = document.getElementById("download-results-btn");
  if (downloadResultsBtn) {
    downloadResultsBtn.addEventListener("click", downloadResults);
  }

  // Webcam controls
  const webcamToggleBtn = document.getElementById("webcam-toggle-btn");
  if (webcamToggleBtn) {
    webcamToggleBtn.addEventListener("click", toggleWebcam);
  }

  // Audio controls
  const micToggleBtn = document.getElementById("mic-toggle-btn");
  if (micToggleBtn) {
    micToggleBtn.addEventListener("click", toggleMicrophone);
  }

  const recordBtn = document.getElementById("record-btn");
  if (recordBtn) {
    recordBtn.addEventListener("click", startRecording);
  }

  const stopRecordBtn = document.getElementById("stop-record-btn");
  if (stopRecordBtn) {
    stopRecordBtn.addEventListener("click", stopRecording);
  }

  const ttsBtn = document.getElementById("tts-btn");
  if (ttsBtn) {
    ttsBtn.addEventListener("click", speakQuestion);
  }

  // Face recognition controls
  const uploadReferenceBtn = document.getElementById("upload-reference-btn");
  const startFaceCameraBtn = document.getElementById("start-camera-btn");
  const captureFaceBtn = document.getElementById("capture-face-btn");
  const skipFaceBtn = document.getElementById("skip-face-recognition");
  const useFaceCheckbox = document.getElementById("use-face-recognition");

  if (uploadReferenceBtn) {
    uploadReferenceBtn.addEventListener("click", uploadReference);
  }
  if (startFaceCameraBtn) {
    startFaceCameraBtn.addEventListener("click", startFaceCamera);
  }
  if (captureFaceBtn) {
    captureFaceBtn.addEventListener("click", captureFace);
  }
  if (skipFaceBtn) {
    skipFaceBtn.addEventListener("click", skipFaceRecognition);
  }

  if (useFaceCheckbox) {
    useFaceCheckbox.addEventListener("change", function () {
      const status = this.checked
        ? "Face recognition aktif"
        : "Face recognition dinonaktifkan";
      showFaceResult(status, this.checked);
      if (!this.checked) {
        faceRecognitionPassed = true;
        enableProceedToAnalysis();
      } else {
        faceRecognitionPassed = false;
        disableProceedToAnalysis();
      }
    });
  }

  // Tombol Lanjut ke Analisis CV (dari Face Recognition)
  const proceedBtn = document.getElementById("proceed-to-cv-analysis-btn");
  if (proceedBtn) {
    proceedBtn.addEventListener("click", function () {
      showCVAnalysisFromFace();
    });
  }

  // Tombol Kembali ke Upload CV (dari Face Recognition)
  const backToUploadBtn = document.getElementById("back-to-cv-upload-btn");
  if (backToUploadBtn) {
    backToUploadBtn.addEventListener("click", function () {
      stopFaceCamera();
      document.getElementById("face-recognition-section").classList.add("hidden");
      document.getElementById("cv-upload-section").classList.remove("hidden");
      faceRecognitionPassed = false;
      faceReferenceUploaded = false;
      setActiveStep(1);
    });
  }

  // Back to CV btn (dari job recommendations -> kembali ke cv analysis)
  const backToCVBtn = document.getElementById("back-to-cv-btn");
  if (backToCVBtn) {
    backToCVBtn.addEventListener("click", backToCV);
  }

  // Choose different job btn
  const chooseDifferentJobBtn = document.getElementById("choose-different-job-btn");
  if (chooseDifferentJobBtn) {
    chooseDifferentJobBtn.addEventListener("click", backToJobsRecommendations);
  }
}

// ===== CV WORKFLOW FUNCTIONS =====

async function handleCVUpload() {
  const candidateName = document.getElementById("candidate-name-cv").value;
  const cvText = document.getElementById("cv-text").value;

  if (!candidateName || !cvText) {
    showError("Please fill in all fields");
    return;
  }

  if (cvText.length < 50) {
    showError("CV text must be at least 50 characters");
    return;
  }

  const cvUploadLoading = document.getElementById("cv-upload-loading");
  const cvUploadForm = document.getElementById("cv-upload-form");
  cvUploadForm.style.display = "none";
  cvUploadLoading.classList.remove("hidden");

  try {
    const response = await fetch("/api/upload-cv", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cvText: cvText,
        sessionId: sessionId,
      }),
    });

    const data = await response.json();

    if (data.status === "success") {
      currentCVAnalysis = data.analysis;
      currentInterviewData.candidateName = candidateName;
      currentInterviewData.cvAnalysis = data.analysis;

      cvUploadLoading.classList.add("hidden");
      cvUploadForm.style.display = "block";
      document.getElementById("cv-upload-section").classList.add("hidden");
      document.getElementById("face-recognition-section").classList.remove("hidden");

      faceRecognitionPassed = false;
      faceReferenceUploaded = false;
      disableProceedToAnalysis();
      updateFaceStatusBadge(false);

      setActiveStep(2);
    } else {
      showError(data.message);
      cvUploadLoading.classList.add("hidden");
      cvUploadForm.style.display = "block";
    }
  } catch (error) {
    console.error("Error uploading CV:", error);
    showError("Error uploading CV: " + error.message);
    cvUploadLoading.classList.add("hidden");
    cvUploadForm.style.display = "block";
  }
}

function showCVAnalysisFromFace() {
  stopFaceCamera();
  const analysis = currentInterviewData.cvAnalysis || currentCVAnalysis;
  const candidateName = currentInterviewData.candidateName;
  document.getElementById("face-recognition-section").classList.add("hidden");
  showCVAnalysis(analysis, candidateName);
  setActiveStep(3);
}

function updateFaceStatusBadge(passed) {
  const badge = document.getElementById("face-status-badge");
  if (!badge) return;
  if (passed) {
    badge.innerHTML = `
      <span class="bg-green-100 text-green-800 text-sm font-semibold px-4 py-2 rounded-full border border-green-300">
        <i class="fas fa-check-circle mr-1"></i> Verifikasi Berhasil
      </span>`;
  } else {
    badge.innerHTML = `
      <span class="bg-yellow-100 text-yellow-800 text-sm font-semibold px-4 py-2 rounded-full border border-yellow-300">
        <i class="fas fa-clock mr-1"></i> Menunggu Verifikasi
      </span>`;
  }
}

function enableProceedToAnalysis() {
  const btn = document.getElementById("proceed-to-cv-analysis-btn");
  if (!btn) return;
  btn.disabled = false;
  btn.classList.remove("opacity-50", "cursor-not-allowed");
  btn.classList.add("hover:bg-indigo-700", "transform", "hover:scale-105");
}

function disableProceedToAnalysis() {
  const btn = document.getElementById("proceed-to-cv-analysis-btn");
  if (!btn) return;
  btn.disabled = true;
  btn.classList.add("opacity-50", "cursor-not-allowed");
  btn.classList.remove("hover:bg-indigo-700", "transform", "hover:scale-105");
}

function showCVAnalysis(analysis, candidateName) {
  currentInterviewData.candidateName = candidateName;

  document.getElementById("exp-level-badge").textContent = analysis.experience_level.toUpperCase();
  document.getElementById("skills-count").textContent = analysis.total_skills_found;
  document.getElementById("categories-count").textContent = analysis.summary.categories_found;

  const skillsList = document.getElementById("skills-list");
  skillsList.innerHTML = "";
  if (analysis.skills && analysis.skills.length > 0) {
    analysis.skills.forEach((skill) => {
      const skillTag = document.createElement("span");
      skillTag.className = "bg-blue-100 text-blue-800 text-sm font-semibold py-1 px-3 rounded-full";
      skillTag.textContent = skill;
      skillsList.appendChild(skillTag);
    });
  }

  const languagesList = document.getElementById("languages-list");
  languagesList.innerHTML = "";
  if (analysis.programming_languages && analysis.programming_languages.length > 0) {
    analysis.programming_languages.forEach((lang) => {
      const langTag = document.createElement("span");
      langTag.className = "bg-purple-100 text-purple-800 text-sm font-semibold py-1 px-3 rounded-full";
      langTag.textContent = lang;
      languagesList.appendChild(langTag);
    });
  } else {
    const noLangTag = document.createElement("span");
    noLangTag.className = "text-gray-500 text-sm italic";
    noLangTag.textContent = "No programming languages detected";
    languagesList.appendChild(noLangTag);
  }

  document.getElementById("cv-upload-section").classList.add("hidden");
  document.getElementById("face-recognition-section").classList.add("hidden");
  document.getElementById("cv-analysis-section").classList.remove("hidden");
}

async function getRecommendedJobs() {
  if (!currentCVAnalysis) {
    showError("No CV analysis found");
    return;
  }

  try {
    const response = await fetch("/api/recommended-jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: sessionId }),
    });

    const data = await response.json();

    if (data.status === "success") {
      displayJobRecommendations(data.recommended_jobs);
      setActiveStep(4);
    } else {
      showError(data.message);
    }
  } catch (error) {
    console.error("Error fetching jobs:", error);
    showError("Error fetching job recommendations");
  }
}

function displayJobRecommendations(jobs) {
  const jobsList = document.getElementById("jobs-list");
  jobsList.innerHTML = "";

  if (jobs.length === 0) {
    const noJob = document.createElement("div");
    noJob.className = "text-center py-8 text-gray-600";
    noJob.innerHTML = "<p>No matching jobs found. Please check your CV or try later.</p>";
    jobsList.appendChild(noJob);
  } else {
    jobs.forEach((job) => {
      const matchScore = job.match_score;
      const jobCard = document.createElement("div");
      jobCard.className = "bg-white border-l-4 border-blue-500 rounded-lg p-6 shadow-md hover:shadow-lg transition cursor-pointer";
      jobCard.innerHTML = `
        <div class="flex justify-between items-start mb-3">
          <div>
            <h3 class="text-xl font-bold text-gray-800">${job.title}</h3>
            <p class="text-gray-600">${job.company} • ${job.location}</p>
          </div>
          <div class="text-right">
            <div class="text-3xl font-bold text-green-600">${matchScore.match_percentage}%</div>
            <p class="text-sm text-gray-500">Match</p>
          </div>
        </div>
        <p class="text-gray-700 mb-4">${job.description}</p>
        <div class="mb-4">
          <p class="text-sm font-semibold text-gray-700 mb-2">Your Matched Skills:</p>
          <div class="flex flex-wrap gap-2">
            ${matchScore.matched_skills.map(skill => `<span class="bg-green-100 text-green-800 text-xs px-2 py-1 rounded">${skill}</span>`).join("")}
          </div>
        </div>
        ${matchScore.missing_skills.length > 0 ? `
          <div class="mb-4">
            <p class="text-sm font-semibold text-gray-700 mb-2">Skills to Learn:</p>
            <div class="flex flex-wrap gap-2">
              ${matchScore.missing_skills.slice(0, 3).map(skill => `<span class="bg-yellow-100 text-yellow-800 text-xs px-2 py-1 rounded">${skill}</span>`).join("")}
            </div>
          </div>` : ""}
        <button class="w-full mt-4 bg-green-600 hover:bg-green-700 text-white font-semibold py-2 px-4 rounded transition">
          Select This Position
        </button>
      `;
      jobCard.querySelector("button").addEventListener("click", () => selectJob(job));
      jobsList.appendChild(jobCard);
    });
  }

  document.getElementById("cv-analysis-section").classList.add("hidden");
  document.getElementById("job-recommendations-section").classList.remove("hidden");
}

function selectJob(job) {
  selectedJobId = job.id;
  showInterviewSetup(job);
  setActiveStep(5);
}

function showInterviewSetup(job) {
  document.getElementById("job-selected-title").textContent = `You selected: ${job.title}`;
  document.getElementById("interview-job-title").textContent = job.title;
  document.getElementById("interview-company").textContent = job.company;

  document.getElementById("job-recommendations-section").classList.add("hidden");
  document.getElementById("interview-setup-section").classList.remove("hidden");

  enableStartInterview();
}

function enableStartInterview() {
  const startInterviewBtn = document.getElementById("start-interview-btn");
  if (!startInterviewBtn) return;
  startInterviewBtn.disabled = false;
  startInterviewBtn.classList.remove("opacity-70", "cursor-not-allowed");
  startInterviewBtn.classList.add("hover:bg-green-700", "transform", "hover:scale-105");
}

function startInterviewFromJob() {
  if (!selectedJobId) {
    showError("No job selected");
    return;
  }

  if (!currentInterviewData.candidateName) {
    showError("Candidate name not found");
    return;
  }

  socket.emit("start-interview", {
    role: "general",
    candidateName: currentInterviewData.candidateName,
    jobId: selectedJobId,
  });
}

function backToCV() {
  document.getElementById("job-recommendations-section").classList.add("hidden");
  document.getElementById("cv-analysis-section").classList.remove("hidden");
  setActiveStep(3);
}

function backToJobsRecommendations() {
  document.getElementById("interview-setup-section").classList.add("hidden");
  document.getElementById("job-recommendations-section").classList.remove("hidden");
  setActiveStep(4);
}

// ===== INTERVIEW FUNCTIONS =====

function addMessage(sender, message, type = "message") {
  const chatMessages = document.getElementById("chat-messages");
  const messageDiv = document.createElement("div");
  messageDiv.className = "chat-bubble";

  if (sender === "ai") {
    messageDiv.innerHTML = `
      <div class="bg-blue-50 border-l-4 border-blue-500 p-4 rounded text-gray-800">
        <strong class="text-blue-600">AI Interviewer:</strong>
        <p class="mt-2 whitespace-pre-wrap">${message}</p>
      </div>`;
  } else if (sender === "user") {
    messageDiv.innerHTML = `
      <div class="bg-green-50 border-l-4 border-green-500 p-4 rounded text-gray-800">
        <strong class="text-green-600">Your Answer:</strong>
        <p class="mt-2 whitespace-pre-wrap">${message}</p>
      </div>`;
  }

  chatMessages.appendChild(messageDiv);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function startInterview(data) {
  const interviewSection = document.getElementById("interview-section");
  const cvUploadSection = document.getElementById("cv-upload-section");
  const faceRecognitionSection = document.getElementById("face-recognition-section");
  const cvAnalysisSection = document.getElementById("cv-analysis-section");
  const jobRecommendationsSection = document.getElementById("job-recommendations-section");
  const interviewSetupSection = document.getElementById("interview-setup-section");
  const resultsSection = document.getElementById("results-section");

  cvUploadSection.classList.add("hidden");
  faceRecognitionSection.classList.add("hidden");
  cvAnalysisSection.classList.add("hidden");
  jobRecommendationsSection.classList.add("hidden");
  interviewSetupSection.classList.add("hidden");
  resultsSection.classList.add("hidden");
  interviewSection.classList.remove("hidden");

  const progressBar = document.getElementById("step-progress-bar");
  if (progressBar) progressBar.style.display = "none";

  const currentRole = document.getElementById("current-role");
  if (currentRole) {
    currentRole.textContent = data.jobTitle || data.role || "Interview";
  }

  addMessage("ai", data.message, "welcome");

  if (data.firstQuestion) {
    setTimeout(() => {
      displayNextQuestion(data.firstQuestion);
    }, 1000);
  }

  const answerInput = document.getElementById("answer-input");
  if (answerInput) {
    setTimeout(() => { answerInput.focus(); }, 1500);
  }

  showNotification("💪 You got this! Remember to take your time with each answer", "info");
}

function displayNextQuestion(questionData) {
  currentQuestion = questionData;

  const questionCounter = document.getElementById("question-counter");
  const currentQuestionText = document.getElementById("current-question-text");

  if (questionCounter) {
    questionCounter.textContent = `${questionData.questionNumber}/${questionData.totalQuestions}`;
  }

  if (currentQuestionText) {
    currentQuestionText.textContent = questionData.question;
  }

  addMessage("ai", questionData.question, "question");

  const answerInput = document.getElementById("answer-input");
  if (answerInput) {
    answerInput.value = "";
    answerInput.focus();
  }

  updateCharCount();
}

function displayAnswerEvaluation(evaluation) {
  const feedback = `Score: ${evaluation.score}/100\n\n💬 Feedback: ${evaluation.feedback}`;
  addMessage("ai", feedback, "evaluation");

  const submitAnswerBtn = document.getElementById("submit-answer-btn");
  if (submitAnswerBtn) {
    submitAnswerBtn.disabled = false;
    submitAnswerBtn.innerHTML = '<i class="fas fa-paper-plane mr-2"></i>Submit Answer';
  }

  showTypingIndicator();
}

function showTypingIndicator() {
  const chatMessages = document.getElementById("chat-messages");
  const typingDiv = document.createElement("div");
  typingDiv.className = "flex items-center space-x-2 text-gray-500 italic";
  typingDiv.id = "typing-indicator";
  typingDiv.innerHTML = `
    <div class="typing-indicator"></div>
    <span>Python AI is preparing the next question...</span>`;
  chatMessages.appendChild(typingDiv);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function hideTypingIndicator() {
  const typingIndicator = document.getElementById("typing-indicator");
  if (typingIndicator) typingIndicator.remove();
}

function submitAnswer() {
  const answerInput = document.getElementById("answer-input");
  const answer = answerInput.value.trim();

  if (answer.length < 10) {
    showError("Please provide a detailed answer (at least 10 characters)");
    return;
  }

  if (!currentQuestion) {
    showError("No question available");
    return;
  }

  const submitAnswerBtn = document.getElementById("submit-answer-btn");
  submitAnswerBtn.disabled = true;
  submitAnswerBtn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i>Evaluating...';

  addMessage("user", answer, "answer");

  socket.emit("submit-answer", {
    answer: answer,
    question: currentQuestion.question,
  });

  answerInput.value = "";
  updateCharCount();
}

function showInterviewResults(summary) {
  const interviewSection = document.getElementById("interview-section");
  const resultsSection = document.getElementById("results-section");

  interviewSection.classList.add("hidden");
  resultsSection.classList.remove("hidden");

  document.getElementById("final-score").textContent = summary.averageScore;
  document.getElementById("score-label").textContent = getScoreLabel(summary.averageScore);
  document.getElementById("overall-feedback").textContent = summary.overallFeedback;

  currentInterviewData.results = summary;
  showNotification("Interview completed! 🎊", "success");
}

function getScoreLabel(score) {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "Very Good";
  if (score >= 70) return "Good";
  if (score >= 60) return "Fair";
  return "Needs Improvement";
}

function restartInterview() {
  location.reload();
}

function downloadResults() {
  if (!currentInterviewData.results) {
    showError("No results to download");
    return;
  }
  const jsonData = JSON.stringify(currentInterviewData, null, 2);
  const blob = new Blob([jsonData], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `interview-results-${new Date().getTime()}.json`;
  a.click();
}

// ===== UTILITY FUNCTIONS =====

function setupCharacterCounter() {
  const answerInput = document.getElementById("answer-input");
  if (answerInput) {
    answerInput.addEventListener("input", updateCharCount);
  }
}

function updateCharCount() {
  const answerInput = document.getElementById("answer-input");
  const charCount = document.getElementById("char-count");
  const submitAnswerBtn = document.getElementById("submit-answer-btn");

  if (charCount && answerInput) {
    const count = answerInput.value.length;
    charCount.textContent = count;
    if (submitAnswerBtn) {
      submitAnswerBtn.disabled = count < 10;
    }
  }
}

// ===== WEBCAM (FIXED) =====
async function toggleWebcam() {
  const webcamVideo = document.getElementById("webcam-video");
  const webcamToggleBtn = document.getElementById("webcam-toggle-btn");
  const webcamPlaceholder = document.getElementById("webcam-placeholder");
  const webcamStatus = document.getElementById("webcam-status");

  if (localStream && localStream.getVideoTracks().length > 0) {
    // Turn OFF
    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
    webcamVideo.srcObject = null;
    webcamVideo.style.display = "none";
    if (webcamPlaceholder) webcamPlaceholder.style.display = "flex";
    if (webcamStatus) webcamStatus.textContent = 'Click "Enable Webcam" to start monitoring';
    webcamToggleBtn.innerHTML = '<i class="fas fa-camera mr-1"></i>Enable Webcam';
    webcamToggleBtn.className = webcamToggleBtn.className.replace("bg-red-600 hover:bg-red-700", "bg-blue-600 hover:bg-blue-700");
  } else {
    // Turn ON
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      webcamVideo.srcObject = localStream;
      webcamVideo.style.display = "block";
      // FIXED: hide placeholder & update status
      if (webcamPlaceholder) webcamPlaceholder.style.display = "none";
      if (webcamStatus) {
        webcamStatus.innerHTML = '<span class="text-green-600 font-semibold">🟢 Webcam active — you are being monitored</span>';
      }
      webcamToggleBtn.innerHTML = '<i class="fas fa-camera mr-1"></i>Disable Webcam';
      showNotification("Webcam enabled", "success");
    } catch (error) {
      showError("Webcam access denied");
    }
  }
}

// ===== AUDIO & RECORDING (FIXED + ENHANCED) =====

async function toggleMicrophone() {
  try {
    if (isMicEnabled) {
      // Turn OFF mic
      if (mediaRecorder && mediaRecorder.stream) {
        mediaRecorder.stream.getTracks().forEach((track) => track.stop());
      }
      if (audioContext) {
        audioContext.close();
        audioContext = null;
      }
      stopWaveform();
      isMicEnabled = false;
      document.getElementById("mic-toggle-btn").innerHTML = '<i class="fas fa-microphone mr-1"></i>Enable';
      document.getElementById("record-btn").disabled = true;

      // Show idle text again
      const idleText = document.getElementById("waveform-idle-text");
      if (idleText) idleText.style.display = "flex";

    } else {
      // Turn ON mic
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(audioStream);
      isMicEnabled = true;
      document.getElementById("record-btn").disabled = false;
      document.getElementById("mic-toggle-btn").innerHTML = '<i class="fas fa-microphone-slash mr-1"></i>Disable';
      showNotification("Microphone enabled — klik Start Recording lalu bicara!", "success");

      // Hide idle text
      const idleText = document.getElementById("waveform-idle-text");
      if (idleText) idleText.style.display = "none";

      // Setup waveform visualizer
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 64;
      const source = audioContext.createMediaStreamSource(audioStream);
      source.connect(analyser);
      drawWaveform();
    }
  } catch (error) {
    showError("Microphone access denied");
  }
}

function drawWaveform() {
  const canvas = document.getElementById("waveform-canvas");
  if (!canvas || !analyser) return;
  const ctx = canvas.getContext("2d");
  const bufferLength = analyser.frequencyBinCount;
  const dataArray = new Uint8Array(bufferLength);

  function draw() {
    waveformAnimFrame = requestAnimationFrame(draw);
    analyser.getByteFrequencyData(dataArray);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const barWidth = (canvas.width / bufferLength) * 2.2;
    let x = 0;
    for (let i = 0; i < bufferLength; i++) {
      const barHeight = (dataArray[i] / 255) * canvas.height;
      const gradient = ctx.createLinearGradient(0, canvas.height, 0, 0);
      gradient.addColorStop(0, isRecording ? "#ef4444" : "#6366f1");
      gradient.addColorStop(1, isRecording ? "#f97316" : "#a78bfa");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      // Fallback for browsers without roundRect
      if (ctx.roundRect) {
        ctx.roundRect(x, canvas.height - barHeight, barWidth - 2, Math.max(barHeight, 2), 2);
      } else {
        ctx.rect(x, canvas.height - barHeight, barWidth - 2, Math.max(barHeight, 2));
      }
      ctx.fill();
      x += barWidth;
    }
  }
  draw();
}

function stopWaveform() {
  if (waveformAnimFrame) {
    cancelAnimationFrame(waveformAnimFrame);
    waveformAnimFrame = null;
  }
  const canvas = document.getElementById("waveform-canvas");
  if (canvas) {
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

function startRecording() {
  if (!mediaRecorder || !isMicEnabled) return;
  audioChunks = [];

  mediaRecorder.ondataavailable = (e) => {
    if (e.data.size > 0) audioChunks.push(e.data);
  };

  mediaRecorder.onstop = () => {
    // Create audio playback after recording stops
    const blob = new Blob(audioChunks, { type: "audio/webm" });
    const url = URL.createObjectURL(blob);

    let player = document.getElementById("audio-playback");
    if (!player) {
      player = document.createElement("audio");
      player.id = "audio-playback";
      player.controls = true;
      player.className = "w-full mt-2 rounded-lg border border-gray-200";
      const waveformEl = document.getElementById("audio-waveform");
      if (waveformEl && waveformEl.parentNode) {
        waveformEl.parentNode.insertBefore(player, waveformEl.nextSibling);
      }
    }
    player.src = url;

    // Add playback label if not exists
    if (!document.getElementById("playback-label")) {
      const label = document.createElement("p");
      label.id = "playback-label";
      label.className = "text-xs text-gray-500 mt-1 text-center";
      label.textContent = "🔊 Dengarkan rekaman sebelum submit";
      player.parentNode.insertBefore(label, player.nextSibling);
    }

    showNotification("✅ Rekaman selesai — dengarkan atau submit jawaban!", "success");
  };

  mediaRecorder.start(100); // collect data every 100ms
  isRecording = true;
  recordingStartTime = Date.now();

  // Update UI → recording state
  document.getElementById("record-btn").disabled = true;
  document.getElementById("stop-record-btn").disabled = false;

  const statusEl = document.getElementById("recording-status");
  const pulseEl = document.getElementById("recording-pulse");
  if (statusEl) {
    statusEl.textContent = "● REC";
    statusEl.className = "text-xs bg-red-100 text-red-700 px-2 py-1 rounded font-bold";
  }
  if (pulseEl) {
    pulseEl.className = "w-3 h-3 bg-red-500 rounded-full animate-pulse";
  }

  // ===== DURATION TIMER (FIXED) =====
  durationInterval = setInterval(() => {
    const elapsed = Math.floor((Date.now() - recordingStartTime) / 1000);
    const mins = String(Math.floor(elapsed / 60)).padStart(2, "0");
    const secs = String(elapsed % 60).padStart(2, "0");
    const durEl = document.getElementById("recording-duration");
    if (durEl) durEl.textContent = `${mins}:${secs}`;
  }, 1000);

  // ===== SPEECH-TO-TEXT → AUTO-FILL ANSWER =====
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR) {
    speechRecognition = new SR();
    speechRecognition.lang = "en-US"; //ini loh kalau mau ubah interview ke indo ganti jadi ID
    speechRecognition.continuous = true;
    speechRecognition.interimResults = true;

    let finalTranscript = "";

    speechRecognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript + " ";
        } else {
          interim += event.results[i][0].transcript;
        }
      }
      const answerInput = document.getElementById("answer-input");
      if (answerInput) {
        answerInput.value = finalTranscript + interim;
        updateCharCount();
        answerInput.scrollTop = answerInput.scrollHeight;
      }
    };

    speechRecognition.onerror = (e) => {
      if (e.error !== "no-speech") {
        console.warn("Speech recognition error:", e.error);
      }
    };

    // Auto-restart jika browser stop sendiri aseli cuy
    speechRecognition.onend = () => {
      if (isRecording && speechRecognition) {
        try { speechRecognition.start(); } catch (e) { /* already started */ }
      }
    };

    speechRecognition.start();
    showNotification("🎙️ Bicara sekarang — jawaban otomatis terisi di kolom!", "info");
  } else {
    showNotification("⚠️ Browser tidak support speech-to-text, silakan ketik manual", "info");
  }
}

function stopRecording() {
  if (!mediaRecorder || !isRecording) return;
  isRecording = false;

  mediaRecorder.stop();

  
  if (speechRecognition) {
    speechRecognition.onend = null; 
    try { speechRecognition.stop(); } catch (e) {}
    speechRecognition = null;
  }

  
  clearInterval(durationInterval);
  durationInterval = null;

  
  document.getElementById("record-btn").disabled = false;
  document.getElementById("stop-record-btn").disabled = true;

  const statusEl = document.getElementById("recording-status");
  const pulseEl = document.getElementById("recording-pulse");
  if (statusEl) {
    statusEl.textContent = "Idle";
    statusEl.className = "text-xs bg-gray-200 text-gray-700 px-2 py-1 rounded";
  }
  if (pulseEl) {
    pulseEl.className = "w-3 h-3 bg-gray-400 rounded-full";
  }
}

function speakQuestion() {
  if (!currentQuestion) {
    showError("No question to speak");
    return;
  }
  const utterance = new SpeechSynthesisUtterance(currentQuestion.question);
  utterance.rate = 0.95;
  window.speechSynthesis.speak(utterance);
}

function showError(message) {
  alert("Error: " + message);
}

function showNotification(message, type = "info") {
  console.log(`[${type.toUpperCase()}] ${message}`);

  // Visual toast notification
  let container = document.getElementById("toast-container");
  if (!container) {
    container = document.createElement("div");
    container.id = "toast-container";
    container.className = "fixed bottom-6 right-6 z-50 flex flex-col gap-2";
    document.body.appendChild(container);
  }

  const colorMap = {
    info: "bg-blue-600",
    success: "bg-green-600",
    error: "bg-red-600",
    warning: "bg-yellow-500",
  };

  const toast = document.createElement("div");
  toast.className = `${colorMap[type] || "bg-gray-700"} text-white px-4 py-3 rounded-lg shadow-lg text-sm font-medium flex items-center gap-2 transition-all duration-300 opacity-0 translate-y-2`;
  toast.innerHTML = `<span>${message}</span>`;
  container.appendChild(toast);

  // Animate in
  requestAnimationFrame(() => {
    toast.classList.remove("opacity-0", "translate-y-2");
    toast.classList.add("opacity-100", "translate-y-0");
  });

  // Auto remove after 3.5s
  setTimeout(() => {
    toast.classList.add("opacity-0");
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

// ===== Face Recognition Helpers =====

function showFaceResult(message, success = false) {
  const faceResult = document.getElementById("face-result");
  if (!faceResult) return;
  faceResult.innerHTML = `<i class="fas fa-${success ? 'check-circle text-green-500' : 'times-circle text-red-500'} mr-2"></i> ${message}`;
  faceResult.style.color = success ? "#15803d" : "#b91c1c";
  faceResult.style.borderColor = success ? "#16a34a" : "#f87171";
  faceResult.style.backgroundColor = success ? "#f0fdf4" : "#fef2f2";
}

async function uploadReference(event) {
  event.preventDefault();
  const fileInput = document.getElementById("reference-image-input");
  if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
    showFaceResult("Pilih file referensi terlebih dahulu.", false);
    return;
  }

  const file = fileInput.files[0];
  const formData = new FormData();
  formData.append("reference_image", file);
  formData.append("sessionId", sessionId);

  try {
    const res = await fetch("/upload_reference", { method: "POST", body: formData });
    const data = await res.json();
    if (data.success) {
      faceReferenceUploaded = true;
      showFaceResult(data.message, true);
    } else {
      showFaceResult(data.message, false);
    }
  } catch (err) {
    showFaceResult("Gagal upload referensi: " + err, false);
  }
}

async function startFaceCamera(event) {
  event.preventDefault();

  if (!document.getElementById("use-face-recognition").checked) {
    showFaceResult("Face recognition dinonaktifkan. Gunakan opsi Lewati jika perlu.", false);
    return;
  }

  const consent = confirm("Kamera akan digunakan hanya untuk verifikasi identitas. Lanjut?");
  if (!consent) {
    showFaceResult("Persetujuan dibatalkan.", false);
    return;
  }

  try {
    faceStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    const video = document.getElementById("face-video");
    video.srcObject = faceStream;
    video.style.display = "block";
    showFaceResult("Kamera aktif. Silakan capture wajah.", true);
  } catch (err) {
    showFaceResult("Gagal mengakses kamera: " + err.message, false);
  }
}

async function captureFace(event) {
  event.preventDefault();

  if (!document.getElementById("use-face-recognition").checked) {
    showFaceResult("Face recognition dinonaktifkan. Gunakan opsi Lewati jika perlu.", false);
    return;
  }

  if (!faceReferenceUploaded) {
    showFaceResult("Upload foto referensi terlebih dahulu.", false);
    return;
  }

  if (!faceStream) {
    showFaceResult("Kamera belum diaktifkan.", false);
    return;
  }

  const video = document.getElementById("face-video");
  const canvas = document.getElementById("face-canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL("image/jpeg");

  try {
    const res = await fetch("/verify_face", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, captured_image: dataUrl }),
    });
    const data = await res.json();

    if (data.success && data.match) {
      faceRecognitionPassed = true;
      showFaceResult(data.message, true);
      updateFaceStatusBadge(true);
      enableProceedToAnalysis();

      setTimeout(() => {
        stopFaceCamera();
        showFaceResult("✅ Verifikasi berhasil! Kamera dimatikan. Klik 'Lanjut ke Analisis CV'.", true);
      }, 1500);

    } else if (data.success && !data.match) {
      faceRecognitionPassed = false;
      showFaceResult(data.message, false);
      updateFaceStatusBadge(false);
      disableProceedToAnalysis();
    } else {
      showFaceResult(data.message || "Verifikasi gagal.", false);
      disableProceedToAnalysis();
    }
  } catch (err) {
    showFaceResult("Gagal verifikasi: " + err, false);
    disableProceedToAnalysis();
  }
}

function skipFaceRecognition(event) {
  event.preventDefault();
  document.getElementById("use-face-recognition").checked = false;
  stopFaceCamera();
  faceRecognitionPassed = true;
  showFaceResult("Face verification dilewati. Anda dapat lanjut ke analisis CV.", true);
  updateFaceStatusBadge(true);
  enableProceedToAnalysis();
}