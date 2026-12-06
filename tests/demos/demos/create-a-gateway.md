---
title: Create a local gateway
voice: af_heart
---

# Create a local gateway

Brief and narration script for `create-a-gateway.demo.ts`, which holds only the clicks. Edit a
line under **Script** and run `pnpm demo build create-a-gateway` to hear it, with no new
recording.

## Brief

- **Goal:** create a second local OpenShell gateway from Settings > Gateways, and understand
  what the driver, bind address and port mean and how Kaiden keeps gateways from colliding.
- **Audience:** Kaiden users who already run sandboxes on `kaiden-local` and want another
  gateway (another driver, or a separate set of sandboxes).
- **End state:** `team-gateway` exists (stopped), and a second gateway asking for its port has
  been refused.

## Before you record (or present)

- A Kaiden dev build: `pnpm run test:e2e:build`.
- Port 17675 free on the host (the demo checks it). The demo's `kaiden-local` takes the first
  free port from 29670, so a Kaiden already running on the host is fine.
- The demo runs on a fresh profile with its own `HOME`, so the gateways it creates are not
  registered in your own `~/.config/openshell`. Kaiden stops them when it closes.

## What viewers need to know

Each point was checked in the code (paths from the repository root) or in the app.

1. **What a gateway is.** The Gateways page subtitle: "The runtime that provisions sandboxes,
   enforces policy, and routes inference traffic."
   (`packages/renderer/src/lib/preferences/PreferencesOpenshellGatewaysRendering.svelte`)
2. **Driver** is where the gateway runs sandboxes: `vm`, `podman` or `docker`, written as
   `compute_driver` in the gateway's config
   (`packages/main/src/plugin/openshell-cli/openshell-gateway.toml.template`). The default is
   VM on macOS and Linux, Podman elsewhere (`getDefaultLocalGatewayDriver()` in
   `openshell-gateway.ts`).
3. **Name** must match `^[a-z0-9][a-z0-9._-]*$`, must not be `kaiden-local` ("reserved by
   Kaiden") and must not belong to a listed gateway, running or stopped ("A gateway with this
   name already exists"). The dialog checks as you type; the main process checks again on Create
   (`validateGatewayName`, `validateLocalGateway`).
4. **Bind address** is the address the gateway listens on (`--bind-address`). The field is
   read-only at `127.0.0.1`, and the main process rejects any other value ("Local gateways must
   bind to 127.0.0.1"). Gateways Kaiden starts set `allow_unauthenticated_users = true`, which is
   why they must stay local (comment in the config template, openkaiden/kaiden#3150).
5. **Port** is where clients reach the gateway (`http://127.0.0.1:<port>`). Checks:
   - 1024 to 65535, as you type ("Enter a port between 1024 and 65535") and again on Create.
   - Free on this machine, as you type: `isFreePort` tries to listen on `localhost`, `0.0.0.0`
     and every IPv4 address of the host (`packages/main/src/plugin/util/port.ts`); a failure
     shows "Port N is already in use" and Create stays disabled.
   - Not assigned to another registered local gateway, checked on Create. A stopped gateway
     frees the port at the OS level but keeps its registration, so the as-you-type check passes
     and Create fails with "Port N is already assigned to gateway "<name>""
     (`validateLocalGateway` in `openshell-gateway.ts`).
6. **A new gateway becomes the active one.** After Create, the Gateways page lists
   `team-gateway` under Active Gateway and `kaiden-local` under Other Gateways (seen in the
   rehearsal's page snapshot).

## Script

<!--
One "### step" per step in create-a-gateway.demo.ts, in the same order.
- A "|" marks where the step's click lands in the line: the words before it play first, the
  click happens, then the words after it play over the new screen. With no "|", the line starts
  as the click happens.
- "Label:" is the text shown while a slow step (a wait) is sped up. Waits have no narration.
-->

### open-settings

A gateway is the runtime that provisions your sandboxes and enforces their policies. Gateways live in Settings. |

### open-gateways

Open Gateways. |

### local-ready

Label: Starting kaiden-local

### local-gateway

Kaiden already runs its own gateway, kaiden-local. Note its address and port.

### open-create

Select Create local gateway. | Every field is checked as you type.

### driver

The driver decides where this gateway runs sandboxes: in virtual machines, or as Podman or Docker containers. On macOS and Linux, VM is the default.

### name-reserved

Each gateway needs its own name. kaiden-local is reserved for Kaiden's gateway.

### name

Call this one team-gateway.

### bind-address

The bind address is where the gateway listens. It is locked to 127.0.0.1: local gateways accept requests without signing in, so only this machine may reach them.

### port-range

The port is where clients connect. It must be between 1024 and 65535.

### port-in-use

Kaiden also makes sure nothing on this machine listens on that port, on any address. kaiden-local holds this one.

### port-free

Port 17675 is free, so Create is enabled.

### create

Select Create. |

### starting

Label: Starting team-gateway

### created

team-gateway is running on its own port, and becomes the active gateway.

### stop

Now stop it. | A stopped gateway frees its port, but stays registered.

### reopen

Open the dialog again. |

### name-taken

Its name is still taken, even while it is stopped.

### port-reserved

Name this one second-gateway, and ask for port 17675. Nothing listens there now, so the field accepts it.

### create-refused

Select Create. | Kaiden checks every registered gateway, and refuses: team-gateway still owns this port. Every gateway gets its own name and port, and listens only on this machine.
