# LeetCode Auto Solver

An AI-powered assistant that automatically solves LeetCode problems directly from your Chrome browser using Google's Generative AI (Gemini 3.5 Flash).

This project consists of a **Chrome Extension** (frontend) and a **FastAPI** application (backend).

---

## Features

- **Automated Extraction**: Captures problem titles, descriptions, and starter code templates directly from the LeetCode page.
- **Optimized Solutions**: Generates clean, optimized, and properly structured code in your selected programming language.
- **Explanations**: Provides a concise description of the approach and time/space complexity analysis alongside the solution.
- **Flexible Configuration**: Supply your Gemini API key via the backend environment variable or directly through the extension's UI settings.

---

## Project Structure

```text
.
├── backend/            # FastAPI Python backend
│   ├── main.py         # Main API server and Gemini model integration
│   ├── requirements.txt# Backend Python dependencies
│   └── .env.example    # Configuration template for environment variables
└── extension/          # Chrome Extension (Manifest V3)
    ├── manifest.json   # Chrome Extension configuration
    ├── popup.html      # Popup UI
    ├── popup.js        # Popup interaction and settings logic
    ├── content.js      # Content script to extract problem details
    └── background.js   # Service worker for API requests and tabs
```

---

## Setup & Installation

### 1. Backend Setup

1. Navigate to the `backend` directory:
   ```bash
   cd backend
   ```
2. Create and activate a Python virtual environment:
   ```bash
   # Windows
   python -m venv venv
   .\venv\Scripts\activate

   # macOS/Linux
   python3 -m venv venv
   source venv/bin/activate
   ```
3. Install the required dependencies:
   ```bash
   pip install -r requirements.txt
   ```
4. Set up your environment variables:
   - Copy `.env.example` to `.env`:
     ```bash
     cp .env.example .env
     ```
   - Edit `.env` and add your `GEMINI_API_KEY`.
5. Start the FastAPI server:
   ```bash
   python main.py
   ```
   The backend server will run on `http://127.0.0.1:8000`.

### 2. Chrome Extension Setup

1. Open your Chrome browser and navigate to `chrome://extensions/`.
2. Enable **Developer mode** using the toggle in the top-right corner.
3. Click on the **Load unpacked** button in the top-left.
4. Select the `extension` folder from this repository.
5. The **LeetCode Auto Solver** icon should now appear in your browser's toolbar/extension list.

---

## How to Use

1. Start the FastAPI backend server.
2. Go to any LeetCode problem (e.g., [Two Sum](https://leetcode.com/problems/two-sum/)).
3. Click the extension icon to open the popup.
4. Click **Solve** to send the problem description to Gemini.
5. The extension will display the solved code and a brief explanation.
