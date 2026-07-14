// background.js

// Keep track of solved URLs in this session to prevent infinite auto-solve loops
const solvedProblems = new Set();

// Listen to alarms
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'dailyAutoSolve') {
    console.log("[Background] Daily Auto-Solve Alarm triggered.");
    chrome.storage.local.get(['backendUrl', 'apiKey', 'language', 'dailySolve'], (settings) => {
      if (settings.dailySolve) {
        const backendUrl = settings.backendUrl || 'http://127.0.0.1:8000';
        const apiKey = settings.apiKey || '';
        const language = settings.language || 'python3';
        
        runBackgroundSolve(backendUrl, apiKey, language)
          .then(res => console.log("[Background] Daily Auto-Solve completed successfully:", res))
          .catch(err => console.error("[Background] Daily Auto-Solve failed:", err));
      }
    });
  }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'solveProblem') {
    handleSolve(request.tabId, request.backendUrl, request.apiKey, request.language)
      .then(result => sendResponse({ success: true, result }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true; // Keep message channel open for async response
  }

  if (request.action === 'autoSolveCheck') {
    const url = request.url;
    if (solvedProblems.has(url)) {
      console.log("[Background] Already attempted auto-solve for this page. Skipping.");
      return;
    }
    
    // Retrieve stored settings
    chrome.storage.local.get(['backendUrl', 'apiKey', 'language'], (settings) => {
      const backendUrl = settings.backendUrl || 'http://127.0.0.1:8000';
      const apiKey = settings.apiKey || '';
      const language = settings.language || 'python3';

      solvedProblems.add(url);
      
      handleSolve(sender.tab.id, backendUrl, apiKey, language)
        .then(result => console.log("[Background] Auto-solve success:", result))
        .catch(err => console.error("[Background] Auto-solve failure:", err));
    });
  }

  if (request.action === 'updateAlarm') {
    if (request.enabled) {
      chrome.alarms.create('dailyAutoSolve', { periodInMinutes: 1440 });
      console.log("[Background] Registered dailyAutoSolve alarm.");
    } else {
      chrome.alarms.clear('dailyAutoSolve');
      console.log("[Background] Cleared dailyAutoSolve alarm.");
    }
    sendResponse({ success: true });
  }

  if (request.action === 'triggerDailySolve') {
    runBackgroundSolve(request.backendUrl, request.apiKey, request.language)
      .then(result => sendResponse({ success: true, ...result }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true; // Keep message channel open for async response
  }
});

// Primary function to solve the active tab problem
async function handleSolve(tabId, backendUrl, apiKey, language) {
  // 1. Get problem description from content script
  const problemInfo = await new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, { action: 'extractProblem' }, (response) => {
      if (chrome.runtime.lastError) {
        return reject(new Error("Cannot read tab content. Is LeetCode fully loaded?"));
      }
      if (response && response.success) {
        resolve(response);
      } else {
        reject(new Error(response ? response.error : "Failed to extract problem details."));
      }
    });
  });

  // Get code template if available (run query via MAIN world or fallback)
  let codeTemplate = "";
  try {
    const templateResult = await chrome.scripting.executeScript({
      target: { tabId: tabId },
      world: 'MAIN',
      func: () => {
        try {
          const monaco = window.monaco;
          if (monaco && monaco.editor) {
            const models = monaco.editor.getModels();
            if (models && models.length > 0) {
              return models[0].getValue();
            }
          }
          return "";
        } catch (e) {
          return "";
        }
      }
    });
    if (templateResult && templateResult[0]) {
      codeTemplate = templateResult[0].result || "";
    }
  } catch (e) {
    console.warn("Failed to retrieve code template from active tab editor", e);
  }

  // 2. Fetch code from the Python FastAPI backend
  const response = await fetch(`${backendUrl}/api/solve`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      problem_title: problemInfo.title,
      problem_description: problemInfo.description,
      language: language,
      code_template: codeTemplate,
      api_key: apiKey
    })
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.detail || `Server error: ${response.statusText}`);
  }

  const { code, explanation } = await response.json();

  // 3. Inject code into the LeetCode Monaco editor in MAIN world context
  const injectionResult = await chrome.scripting.executeScript({
    target: { tabId: tabId },
    world: 'MAIN',
    func: async (solvedCode) => {
      return new Promise((resolve) => {
        let attempts = 0;
        const interval = setInterval(() => {
          attempts++;
          try {
            const monaco = window.monaco;
            if (monaco && monaco.editor) {
              const models = monaco.editor.getModels();
              if (models && models.length > 0) {
                models[0].setValue(solvedCode);
                clearInterval(interval);
                return resolve({ success: true });
              }
            }
            
            // Fallback: try pasting via DOM textareas
            const textarea = document.querySelector('.monaco-editor textarea') || document.querySelector('.view-lines') || document.querySelector('textarea');
            if (textarea && textarea.offsetParent !== null) {
              textarea.focus();
              document.execCommand('selectAll', false, null);
              document.execCommand('insertText', false, solvedCode);
              clearInterval(interval);
              return resolve({ success: true, method: 'fallback_textarea' });
            }
          } catch (e) {
            // ignore and retry
          }
          
          if (attempts >= 15) {
            clearInterval(interval);
            resolve({ success: false, error: 'Could not locate Monaco Editor after 15 seconds of waiting.' });
          }
        }, 1000);
      });
    },
    args: [code]
  });

  const success = injectionResult && injectionResult[0] && injectionResult[0].result && injectionResult[0].result.success;
  if (!success) {
    const errorMsg = injectionResult && injectionResult[0] && injectionResult[0].result && injectionResult[0].result.error;
    throw new Error(`Failed to inject code: ${errorMsg || 'Unknown error'}`);
  }

  // 4. Click the submit button on LeetCode page
  await chrome.scripting.executeScript({
    target: { tabId: tabId },
    func: async () => {
      return new Promise((resolve) => {
        let attempts = 0;
        const interval = setInterval(() => {
          attempts++;
          let submitBtn = document.querySelector('button[data-cy="submit-code-btn"]') || document.querySelector('[data-e2e-locator="console-submit-button"]');
          if (!submitBtn) {
            const buttons = Array.from(document.querySelectorAll('button'));
            submitBtn = buttons.find(b => b.textContent.trim().toLowerCase() === 'submit');
          }
          
          if (submitBtn) {
            submitBtn.click();
            clearInterval(interval);
            return resolve(true);
          }
          
          if (attempts >= 15) {
            clearInterval(interval);
            resolve(false);
          }
        }, 1000);
      });
    }
  });

  return { code, explanation };
}

// // Helper to send progress to popup
function sendProgress(message) {
  chrome.runtime.sendMessage({ action: 'progressUpdate', message }).catch(() => {});
}

// Background solver execution flow (no tab visit required)
async function runBackgroundSolve(backendUrl, apiKey, language) {
  sendProgress('Creating background tab to bypass CSRF...');
  const tab = await chrome.tabs.create({ url: 'https://leetcode.com/', active: false });

  await new Promise((resolve) => {
    if (tab.status === 'complete') return resolve();
    const timeoutId = setTimeout(() => { chrome.tabs.onUpdated.removeListener(listener); resolve(); }, 8000);
    function listener(tabId, info) {
      if (tabId === tab.id && info.status === 'complete') {
        clearTimeout(timeoutId); chrome.tabs.onUpdated.removeListener(listener); resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });

  try {
    sendProgress('Fetching problem list and details from LeetCode...');
    const detailsResult = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async (language) => {
        const csrfMatch = document.cookie.match(/csrftoken=([^;]+)/);
        if (!csrfMatch) throw new Error("CSRF token not found. Please log in.");
        const csrfToken = csrfMatch[1];

        const listRes = await fetch('https://leetcode.com/api/problems/algorithms/');
        if (!listRes.ok) throw new Error("Failed to fetch algorithms");
        const data = await listRes.json();
        const unsolved = (data.stat_status_pairs || []).filter(p => p.status !== 'ac' && !p.paid_only);
        if (!unsolved.length) throw new Error("No unsolved free problems found");

        const rand = unsolved[Math.floor(Math.random() * unsolved.length)];
        const slug = rand.stat.question__title_slug;

        const gqlRes = await fetch('https://leetcode.com/graphql', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
          body: JSON.stringify({
            query: `query questionData($titleSlug: String!) { question(titleSlug: $titleSlug) { questionId title content codeSnippets { langSlug code } } }`,
            variables: { titleSlug: slug }
          })
        });
        const gqlData = await gqlRes.json();
        const question = gqlData.data?.question;
        const targetSnippet = question.codeSnippets.find(snip => snip.langSlug === language);

        return {
          slug: slug,
          title: question.title,
          questionId: question.questionId,
          content: question.content,
          codeTemplate: targetSnippet ? targetSnippet.code : "",
          csrfToken: csrfToken
        };
      },
      args: [language]
    });

    const details = detailsResult && detailsResult[0] && detailsResult[0].result;
    if (!details) throw new Error("Failed to extract problem details from background tab.");

    sendProgress(`Generating solution for: ${details.title}...`);
    const solveRes = await fetch(`${backendUrl}/api/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        problem_title: details.title,
        problem_description: details.content,
        language: language,
        code_template: details.codeTemplate,
        api_key: apiKey
      })
    });

    if (!solveRes.ok) {
      const errText = await solveRes.text().catch(() => "");
      throw new Error(`Backend error: ${solveRes.status} ${errText}`);
    }
    const { code } = await solveRes.json();

    sendProgress(`Submitting solution to LeetCode...`);
    const submitResult = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async (slug, questionId, code, language, csrfToken) => {
        const submitRes = await fetch(`https://leetcode.com/problems/${slug}/submit/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
          body: JSON.stringify({ lang: language, question_id: questionId, typed_code: code })
        });
        if (!submitRes.ok) throw new Error("Submission failed");
        const submitData = await submitRes.json();
        const submissionId = submitData.submission_id;

        let status = "PENDING", checkData = null;
        for (let i = 0; i < 20; i++) {
          await new Promise(r => setTimeout(r, 1000));
          const checkRes = await fetch(`https://leetcode.com/submissions/detail/${submissionId}/check/`);
          if (checkRes.ok) {
            checkData = await checkRes.json();
            status = checkData.state;
            if (status !== 'PENDING' && status !== 'STARTED') break;
          }
        }
        return { status: checkData ? (checkData.status_msg || status) : status };
      },
      args: [details.slug, details.questionId, code, language, details.csrfToken]
    });

    const submission = submitResult && submitResult[0] && submitResult[0].result;
    if (!submission) throw new Error("Failed to verify submission.");
    if (submission.status !== 'Accepted') throw new Error(`LeetCode verification result: ${submission.status}`);

    sendProgress('Done!');
    return { problemTitle: details.title, status: submission.status };
  } catch (error) {
    sendProgress(`Error: ${error.message}`);
    throw error;
  } finally {
    chrome.tabs.remove(tab.id);
  }
}
