// Load settings on startup
document.addEventListener('DOMContentLoaded', () => {
  const backendUrlInput = document.getElementById('backendUrl');
  const apiKeyInput = document.getElementById('apiKey');
  const languageSelect = document.getElementById('language');
  const autoSolveCheck = document.getElementById('autoSolve');
  const dailySolveCheck = document.getElementById('dailySolve');
  const solveBtn = document.getElementById('solveBtn');
  const dailySolveBtn = document.getElementById('dailySolveBtn');
  const statusBadge = document.getElementById('statusBadge');
  const logBox = document.getElementById('logBox');

  // Load from chrome.storage.local
  chrome.storage.local.get(['backendUrl', 'apiKey', 'language', 'autoSolve', 'dailySolve'], (result) => {
    if (result.backendUrl) backendUrlInput.value = result.backendUrl;
    if (result.apiKey) apiKeyInput.value = result.apiKey;
    if (result.language) languageSelect.value = result.language;
    if (result.autoSolve !== undefined) autoSolveCheck.checked = result.autoSolve;
    if (result.dailySolve !== undefined) dailySolveCheck.checked = result.dailySolve;
  });

  // Save settings on change
  const saveSettings = () => {
    const dailySolveVal = dailySolveCheck.checked;
    chrome.storage.local.set({
      backendUrl: backendUrlInput.value.trim(),
      apiKey: apiKeyInput.value.trim(),
      language: languageSelect.value,
      autoSolve: autoSolveCheck.checked,
      dailySolve: dailySolveVal
    }, () => {
      // Notify background to update the alarm configuration
      chrome.runtime.sendMessage({
        action: 'updateAlarm',
        enabled: dailySolveVal
      });
    });
  };

  [backendUrlInput, apiKeyInput, languageSelect, autoSolveCheck, dailySolveCheck].forEach(el => {
    el.addEventListener('change', saveSettings);
  });

  function updateStatus(status, text) {
    statusBadge.className = `status-badge ${status}`;
    statusBadge.textContent = status;
    logBox.textContent = text;
  }

  // Trigger manual solve & submit for active tab
  solveBtn.addEventListener('click', async () => {
    updateStatus('working', 'Checking current active tab...');

    // Query active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !tab.url.includes('leetcode.com/problems/')) {
      updateStatus('error', 'Please navigate to a LeetCode problem page first!');
      return;
    }

    updateStatus('working', 'Extracting LeetCode problem statement...');
    
    // Send message to background script to trigger solving
    chrome.runtime.sendMessage({
      action: 'solveProblem',
      tabId: tab.id,
      backendUrl: backendUrlInput.value.trim(),
      apiKey: apiKeyInput.value.trim(),
      language: languageSelect.value
    }, (response) => {
      if (chrome.runtime.lastError) {
        updateStatus('error', `Communication error: ${chrome.runtime.lastError.message}`);
        return;
      }
      if (response && response.success) {
        updateStatus('success', 'Problem solved and submitted successfully!');
      } else {
        updateStatus('error', response ? response.error : 'Failed to solve problem.');
      }
    });
  });

  // Listen for progress updates from background
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === 'progressUpdate') {
      updateStatus('working', msg.message);
    }
  });

  // Trigger background daily solve (no tab/visit needed)
  dailySolveBtn.addEventListener('click', () => {
    updateStatus('working', 'Initiating background auto-solve (no visit required)...');
    
    chrome.runtime.sendMessage({
      action: 'triggerDailySolve',
      backendUrl: backendUrlInput.value.trim(),
      apiKey: apiKeyInput.value.trim(),
      language: languageSelect.value
    }, (response) => {
      if (chrome.runtime.lastError) {
        updateStatus('error', `Communication error: ${chrome.runtime.lastError.message}`);
        return;
      }
      if (response && response.success) {
        updateStatus('success', `Daily Solve success: ${response.problemTitle}\nSubmission ID: ${response.submissionId}\nStatus: ${response.status}`);
      } else {
        updateStatus('error', response ? response.error : 'Failed to execute daily auto-solve.');
      }
    });
  });
});
