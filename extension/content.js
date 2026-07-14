// content.js

// Function to extract problem information
function extractProblemInfo() {
  const titleEl = document.querySelector('div[data-cy="question-title"]') || 
                  document.querySelector('.text-title-large') ||
                  document.querySelector('div[class*="question-title"]');
  
  const title = titleEl ? titleEl.innerText.trim() : document.title.split('-')[0].trim();

  const descEl = document.querySelector('div[data-track-load="description_content"]') || 
                  document.querySelector('[class*="question-content"]') ||
                  document.querySelector('.description__24sA');

  const description = descEl ? descEl.innerText.trim() : 'Could not find problem description.';

  return { title, description };
}

// Receive messages from background script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'extractProblem') {
    try {
      const info = extractProblemInfo();
      sendResponse({ success: true, ...info });
    } catch (e) {
      sendResponse({ success: false, error: e.message });
    }
  }
  return true;
});

// Automatic Solve on Visit trigger (runs when the page is loaded if enabled)
setTimeout(() => {
  chrome.storage.local.get(['autoSolve'], (result) => {
    if (result.autoSolve) {
      // Check if we already solved/submitted or if we need to auto-trigger
      console.log("[LeetCode Auto Solver] Auto-solve is enabled. Initiating solve...");
      chrome.runtime.sendMessage({
        action: 'autoSolveCheck',
        url: window.location.href
      });
    }
  });
}, 3000); // Wait for page elements to load
