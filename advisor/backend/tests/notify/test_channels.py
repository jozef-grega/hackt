import httpx
import respx

from app.db import get_setting, init_db
from app.notify.channels import NtfyChannel
from app.notify.policy import _ntfy_topic


@respx.mock
def test_ntfy_posts_headers():
    route = respx.post("https://ntfy.sh/advisor-abc").mock(return_value=httpx.Response(200))
    NtfyChannel("https://ntfy.sh", "advisor-abc").send("SPY: Quality dip", "Score 72", "http://x/ideas?event=1")
    req = route.calls.last.request
    assert req.headers["Title"] == "SPY: Quality dip"
    assert req.headers["Click"] == "http://x/ideas?event=1"
    assert req.headers["Priority"] == "default"
    assert req.content == b"Score 72"


def test_topic_generated_once():
    s = init_db("sqlite://")()
    t = _ntfy_topic(s)
    assert t.startswith("advisor-") and len(t) == len("advisor-") + 20
    assert _ntfy_topic(s) == t == get_setting(s, "ntfy_topic")
