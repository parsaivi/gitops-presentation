# GitOps — From Laptop to Cluster

The website for a university presentation project on GitOps (course: *Scientific
and Technical Presentation*). It follows the same narrative as the slides —
starting from the problem, not the definition — plus a live interactive
simulator, a review paper, and a video of a real GitOps environment in action.

## Live site

Hosted on GitHub Pages — just open the link, no server or install required:

**https://parsaivi.github.io/gitops-presentation/**

## Running it locally

```bash
git clone https://github.com/parsaivi/gitops-presentation.git
cd gitops-presentation
```

From here, two options:

- **Open `index.html` directly** (double-click) — works in most browsers as-is.
  One caveat: some browsers (Firefox more than Chrome) block local fonts when
  loaded over the `file://` protocol.
- **Run a lightweight local server** (more reliable, always works):
  ```bash
  python3 -m http.server 8000
  ```
  then open <http://localhost:8000>

The site is fully static and offline — no build step, no dependencies, no
outbound network requests.

## What's in this repo

| File / folder | What it is |
|---|---|
| `index.html` | The site itself — single-page, RTL, with an interactive GitOps simulator |
| `GitOps.pdf` | Presentation slides |
| `GitOps-Paper.pdf` | Review paper |
| `GitOps.mp4` | Video — a real GitOps environment, from `git push` to a live Kubernetes deployment |
| `assets/` | The site's font, CSS, and JavaScript |

---

Part of the *Scientific and Technical Presentation* course project — Parsa Malekian.
