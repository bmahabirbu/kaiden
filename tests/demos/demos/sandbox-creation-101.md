---
title: Sandbox creation 101
target: 120
voice: af_heart
---

# Sandbox creation 101

Brief and narration script for `sandbox-creation-101.demo.ts`, which holds only the clicks. The
pipeline reads the words, labels, title and length from this file: edit a line in **Script**
below and run `pnpm demo build sandbox-creation-101` to hear it, with no new recording. The same
script works for a live walkthrough or docs.

## Brief

- **Goal:** create a basic agent sandbox, with no skills and no MCP servers, and explain what
  every wizard step means for the user.
- **Audience:** new Kaiden users who have Podman running and want to try a coding agent safely.
- **Target length:** 120 seconds (set in the settings block above).
- **End state:** a running sandbox with OpenCode on a local model; the user has seen the agent
  answer and the project folder inside the sandbox.

## Before you record (or present)

- A running Podman machine (`podman machine start`).
- Ollama running with `qwen2.5` pulled (`ollama pull qwen2.5`). The demo uses a local model so
  no API key appears on screen.
- A Kaiden dev build: `pnpm run test:e2e:build`.
- The demo resets its project folder on each run: `/Users/Shared/kaiden-demo/hello-web` on macOS
  (it must be under `/Users` for the Podman machine to share it), `/tmp/kaiden-demo/hello-web` on
  Linux. The sandbox is removed after recording, off camera.

## What users need to know

Each point was checked against the app while writing the demo.

1. **The project folder is optional.** Leave it empty for a standalone sandbox.
2. **The project folder is shared live and read-write.** A file created inside the sandbox in
   the project folder appeared in the folder on the Mac. Whatever the agent changes changes your
   real project: commit first. (Where the gateway cannot mount folders, Kaiden copies the folder
   in instead; this demo's macOS + Podman setup mounts it.)
3. **Kaiden writes `.kaiden/workspace.json` into the project folder.** It holds the sandbox's
   settings, such as the network allowlist. Commit it or ignore it, but expect it in `git status`.
4. **Agent and model:** OpenCode is the recommended agent and can use local models (Ollama,
   RamaLama), so no API key is needed. Claude Code and Codex are cloud agents; their keys and
   providers are configured in Settings, as the wizard says.
5. **Tools & Secrets:** by default everything you have set up is attached (skills, MCP
   servers, vault secrets, knowledge bases). Expand _Customize_ only to limit it. A basic sandbox
   needs none.
6. **File System:** the recommended default, _No host filesystem access_, gives the agent no
   host folders beyond the project folder. _Custom Paths_ adds specific folders.
7. **Networking:** the recommended _Developer Preset_ allows package registries
   (`registry.npmjs.org`, `pypi.python.org`) and blocks other hosts; more hosts can be added.
   _Deny All_ blocks all outbound HTTP/HTTPS.
8. **Start-up:** after _Start Sandbox_ the row shows _Provisioning_, then _Running_ (about 17 s
   here, longer on first use while images download). The sandbox runs on the local gateway,
   `kaiden-local`.
9. **Two terminals:** _Agent's Terminal_ runs the agent (OpenCode shows the model it uses, for
   example `qwen2.5:latest ollama`); _Shell Terminal_ is a plain shell in the sandbox, starting in
   `/sandbox`, with the project at `/sandbox/<folder name>`.

## Script

<!--
One "### step" per step in sandbox-creation-101.demo.ts, in the same order.
- A "|" marks where the step's click lands in the line: the words before it play first, the
  click happens, then the words after it play over the new screen. With no "|", the line starts
  as the click happens.
- "Label:" is the text shown while a slow step (a wait) is sped up. Waits have no narration.
-->

### open-sandboxes

A sandbox runs a coding agent in an isolated environment on your machine. You manage them on the Sandboxes page. |

### open-wizard

Select Create Sandbox. | The wizard has five steps.

### name-and-folder

First, point it at your project folder and give it a name. The folder is optional: leave it empty for a standalone sandbox.

### gateway

Label: Starting the local gateway

### agent

Pick the coding agent. OpenCode runs local models, so it needs no API key. Cloud agents use keys from Settings.

### catalog

Label: Loading models

### model

Then choose a model. This one runs locally, on Ollama.

### tools

Tools and Secrets attaches everything you have set up, like skills and MCP servers. A basic sandbox needs none.

### file-system

File System controls other folders on your computer. The recommended default gives the agent nothing beyond your project.

### network

Networking sets what the agent can reach. The developer preset allows registries like npm and PyPI, and blocks other hosts.

### start

Now select Start Sandbox. | Kaiden creates it on the local gateway.

### provision

Label: Starting the sandbox

### running

When the phase shows Running, the sandbox is ready.

### open-terminal

Open it. | The agent's terminal starts OpenCode with your model.

### agent-ready

Label: Starting OpenCode

### prompt

Type a request and press Enter.

<!-- The demo types: "In one sentence, what can you help me with?" -->

### answer

Label: Waiting for the local model

### reply

The answer comes from the model running on your own machine.

### shell

The Shell Terminal gives you a plain shell. Your project is here, along with a dot kaiden folder that saves the sandbox settings.

<!-- The demo types: cd hello-web && ls -a -->

### live-folder

Important: the folder is shared live. Whatever the agent changes lands in your real project, so commit your work first.

<!-- End card: the title from the settings block, with the Kaiden version. -->

## Reusing it

- **Another agent or a cloud model:** change the `agent` card and the `model`. A cloud model
  needs its provider set up in Settings first: do that in `setup`/off camera, never type a key on
  screen. Update the lines that say "local" and "Ollama".
- **Stricter policies:** pick _Deny All_ in `network`, or _Custom Paths_ in `file-system`, and change
  those lines; keep point 2 above in the narration, since it holds whatever the policy.
- **Shorter cut (about 60 s):** drop `open-wizard`, `running` and `reply` and merge `tools` to
  `network` into one line, such as
  "The remaining steps add tools, other folders and network access. The defaults are the safe
  choice."
