from fastapi import FastAPI

app = FastAPI(title="Investment Advisor")


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
