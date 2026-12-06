---
title: Your video title, shown on the end card
---

# Your video title

Copy this file to `demos/<name>.md` (lowercase, dashes: `demos/connect-a-model.md`) and fill it in.
Only the settings block above and the `## Script` section are read by the pipeline; the rest of
the file is notes for people.

## Brief

- **Goal:** what the viewer can do after watching.
- **Audience:** who it is for and what they already have set up.
- **End state:** what is on screen at the end.
- **Needs:** anything the recording machine must have running (Podman, Ollama, a model).

## What viewers need to know

The points the narration must get across. Note how you checked each one: the pipeline only
voices what you write, so a wrong claim ends up in the video.

## Script

<!--
How to write the script:

- One "### step-id" per thing the viewer watches happen: usually one click and the screen it
  opens. Step ids are lowercase with dashes and must be unique. Whoever writes the clicks
  (a developer, or Claude with the demo-video skill) uses the same ids in <name>.demo.ts.
- Under each step, write what the voice says. Speech runs about 2.5 words a second, so a
  60-second video holds about 130 words; one or two short sentences per step reads well.
- A "|" marks where the click lands in the line:
    "Select Create Sandbox. | The wizard has five steps."
  The words before it play while the cursor rests on the button, then the click happens, then
  the words after it start a beat after the new screen appears. Put it between sentences.
  With no "|", the line starts with the click: right for lines about the screen it opens.
- Something slow (an image pull, a sandbox starting) is a wait step: give it a "Label: ..."
  line and no narration. The video speeds it up and shows the label.
- Notes like this one go in HTML comments. Everything else under a step is spoken.
- Optional settings, next to the title: "target: 60" warns when the video is more than 10% off
  that many seconds; "voice: none" makes a silent video with subtitles.

Then run:  pnpm demo build <name>   (after the clicks exist and one recording was made)
-->

### open-page

Say what this feature is for, then where it lives. |

### start-action

Select the button. | Describe the screen that opens.

### slow-step

Label: Starting something

### result

Describe what the viewer sees at the end, and the one thing to remember.
