import threading
import time
import urllib.request
import webbrowser

import uvicorn

URL = "http://127.0.0.1:8000"


def open_when_ready():
    # Wait until the server answers, then open the browser
    while True:
        try:
            urllib.request.urlopen(URL + "/api/health", timeout=1)
            break
        except OSError:
            time.sleep(1)
    webbrowser.open(URL)


if __name__ == "__main__":
    threading.Thread(target=open_when_ready, daemon=True).start()
    uvicorn.run("api:app", host="127.0.0.1", port=8000)