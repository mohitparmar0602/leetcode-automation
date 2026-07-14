import os
import re
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import google.generativeai as genai
from dotenv import load_dotenv

# Load env variables from .env if present
load_dotenv()

app = FastAPI(title="LeetCode Auto Solver Backend")

# Allow CORS for Chrome Extension
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class SolveRequest(BaseModel):
    problem_title: str
    problem_description: str
    language: str = Field(default="python3", description="Programming language for the solution")
    code_template: str = Field(default="", description="Optional starter code template from LeetCode")
    api_key: str = Field(default="", description="Optional user-provided Gemini API key")

class SolveResponse(BaseModel):
    code: str
    explanation: str

def extract_code(text: str, language: str) -> str:
    """
    Extracts the code block from the model's markdown response.
    """
    # Look for code blocks with language tag or just code blocks
    pattern = r"```(?:[a-zA-Z0-9+#]+)?\s*([\s\S]*?)```"
    matches = re.findall(pattern, text)
    if matches:
        # Take the first match
        code = matches[0].strip()
        # Clean up any potential markdown artefacts
        return code
    
    # Fallback if no block was found but text starts/ends with simple code structure
    return text.strip()

@app.get("/api/health")
def health_check():
    return {"status": "ok", "gemini_key_configured": bool(os.getenv("GEMINI_API_KEY"))}

@app.post("/api/solve", response_model=SolveResponse)
def solve_problem(req: SolveRequest):
    api_key = req.api_key or os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise HTTPException(
            status_code=400,
            detail="Gemini API Key is not configured. Please provide it in the extension settings or set GEMINI_API_KEY on the backend."
        )

    try:
        genai.configure(api_key=api_key)
        # Using gemini-3.5-flash as the active model
        model = genai.GenerativeModel('gemini-3.5-flash')
        
        template_instruction = ""
        if req.code_template:
            template_instruction = f"\nStarter Code Template:\n```\n{req.code_template}\n```\nYou MUST complete this exact template. Keep the class, method names, and types unchanged."

        prompt = f"""
You are an expert software engineer and competitive programmer.
Solve the following LeetCode problem.

Title: {req.problem_title}

Description:
{req.problem_description}
{template_instruction}

Requirements:
1. Provide the solution in **{req.language}**.
2. Your response MUST contain a code block in the requested language (e.g. ```{req.language} ... ```) with the solution class/method exactly matching LeetCode's expected structure.
3. Keep the code optimized in terms of time and space complexity.
4. Follow standard coding style guidelines.
5. In addition to the code block, provide a brief, 2-3 sentence explanation of the approach below the code block. Do not mix explanations inside the code block.
"""
        response = model.generate_content(prompt)
        text = response.text
        
        code = extract_code(text, req.language)
        
        # Extract explanation (anything outside the code block, or general response minus code block)
        explanation = text.replace(f"```", "").replace(code, "").strip()
        # Keep explanation short
        explanation = re.sub(r'\n+', '\n', explanation)[:500]
        
        return SolveResponse(code=code, explanation=explanation)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error communicating with Gemini API: {str(e)}")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
