---
title: "ISR 4351 T1/PRI Slip Seconds: When the Clock Says Locked and the NIM Disagrees"
description: "Trace steady T1/PRI slip seconds on a Cisco ISR 4351 to an unlocked NIM PLL, apply the CSCvb01800 workaround, and scope the next check for CMR audio drops."
pubDate: 2026-12-17T21:10:00-05:00
pillar: "unified-communications"
tags: ["ios-xe", "cucm", "health-checks"]
validation:
  posture: "reference"
  testedOn: "Cisco ISR 4351 running IOS XE 17.12.05a (isr4300-universalk9.17.12.05a.SPA.bin) with a single NIM-1MFT-T1/E1 (onboard PVDM4-32) carrying one ISDN PRI, two analog NIMs, and a motherboard PVDM4-64"
  limits: "Validated for T1 slip and errored second remediation on a chassis with one digital T1/E1 NIM. Multi-T1 chassis that share a backplane clock, and the CMR audio-quality complaints that started the ticket, are separate checks."
---

## A Phone Ticket That Ended Up on a T1 Controller

The ticket started where a lot of voice tickets start: one user, intermittent bad audio, and calls that sometimes dropped. By the time it landed on my desk, the usual first-line hardware swaps were already out of the way. The handset, the handset cord, and the phone's Ethernet cable had all been replaced, and the complaints kept coming.

Whoever worked the ticket ahead of me had done solid homework. They pulled the Cisco CallManager CDR/CMR records for the problem calls, saw elevated Severely Concealed Seconds (SCS), followed the destination device to the ISR 4351 (running IOS XE `17.12.05a`) handing calls off to the carrier over an ISDN PRI, and checked the T1 controller and network clock state. The ask was to resolve the network clock issue they'd flagged and get after the SIP SCS audio drops.

The clocking side was very fixable—it just took one layer past the textbook ISR 4000 command, and a 2016 field note to get around an entitlement-gated Cisco bug. One expectation to set up front: cleaning up a T1 removes a known source of voice degradation, but it does not automatically prove the user's SCS complaints are solved. Here is how the clocking issue came apart, what actually locked the NIM, and where the audio investigation goes from here.<!--more-->

## Reading the Baseline Counters

All CLI output below is sanitized and re-typed with a generic hostname (`PSTN-GW01`); the counters and status lines match what I pulled from the gateway. Here is the initial state that came over with the ticket:

```text
PSTN-GW01#show controllers t1
T1 0/1/0 is up
  Applique type is Channelized T1
  Cablelength is long gain36 0db
  No alarms detected.
  alarm-trigger is not set
  Soaking time: 3, Clearance time: 10
  AIS State:Clear  LOS State:Clear  LOF State:Clear
  Framing is ESF, Line Code is B8ZS, Clock Source is Line Primary.
  BER thresholds:  SF = 10e-3  SD = 10e-6
  Data in current interval (820 seconds elapsed):
     0 Line Code Violations, 0 Path Code Violations
     11 Slip Secs, 0 Fr Loss Secs, 0 Line Err Secs, 0 Degraded Mins
     11 Errored Secs, 0 Bursty Err Secs, 0 Severely Err Secs, 0 Unavail Secs
  Total Data (last 24 hours)
     0 Line Code Violations, 0 Path Code Violations,
     1098 Slip Secs, 0 Fr Loss Secs, 0 Line Err Secs, 0 Degraded Mins,
     1098 Errored Secs, 0 Bursty Err Secs, 0 Severely Err Secs, 0 Unavail Secs
PSTN-GW01#show network-clocks
There are no network clock sources configured
Active source = UNAVAILABLE
```

Before touching config, that output already tells most of the story:

- **The physical line is clean.** 0 Line Code Violations, 0 Path Code Violations, 0 Frame Loss Seconds, and AIS/LOS/LOF all clear. Bad cabling, a failing smart jack, or a framing mismatch would show up here first.
- **Slips arrive like clockwork.** 11 slips in 820 seconds works out to about one every 75 seconds, and 1,098 over 24 hours is about one every 79 seconds. In practice I watched them land every 60 to 90 seconds.
- **Errored Seconds match Slip Seconds 1:1.** On an ESF T1, a second with a controlled slip counts as an errored second. When the two numbers are identical and everything else is zero, slips are the *only* errors on the line.

A steady cadence of slips with nothing else wrong is the signature of two clocks that disagree. The carrier's clock and the router's clock are running at slightly different rates, and every so often the router drops or repeats a frame to catch up. On a voice PRI, that shows up as the occasional click, pop, or short gap in audio.

The second command explains why. `show network-clocks` says there are no clock sources configured and the active source is `UNAVAILABLE`.

## How ISR 4000 Clocking Differs From the 2800/2900 Days

On the old 2800/2900 gateways, `network-clock-participate` plus `network-clock-select` kept a PRI's slips away, and plenty of us typed them from muscle memory. The ISR 4000 series changed the syntax and added a piece that's easy to miss:

- `clock source line primary` on the controller tells the NIM's framer to recover clock from the carrier.
- That does **not**, on its own, tell you whether the NIM's hardware phase-locked loop (PLL) is actually locked, or what the chassis is using as its reference.

A config check showed the box was about halfway there:

```text
PSTN-GW01#show running-config | section controller T1 0/1/0
controller T1 0/1/0
 framing esf
 clock source line primary
 linecode b8zs
 cablelength long 0db
 pri-group timeslots 1-24

PSTN-GW01#show running-config | include network-clock
network-clock synchronization automatic
```

Automatic selection was enabled, but nothing was nominated, so the chassis sat on its internal oscillator:

```text
PSTN-GW01#show network-clocks synchronization
Automatic selection process : Enable
Equipment Clock : 2048 (EEC-Option1)
Clock Mode : QL-Disable
ESMC : Disabled
SSM Option : 1
T0 : Internal
Hold-off (global) : 300 ms
Wait-to-restore (global) : 300 sec
Tsm Delay : 180 ms
Revertive : No

Nominated Interfaces
 Interface            SigType     Mode/QL      Prio  QL_IN  ESMC Tx  ESMC Rx
*Internal             NA          NA/Dis       251   -         -         -
```

The command that ended up mattering most reads the NIM's own clocking state:

```text
PSTN-GW01#show platform hardware subslot 0/1 module device networkclock
 primary clock 0, secondary clock 255, ntwk_clk_selected No, ntwk_clk_participate Yes, current clock = 0
PLL status= 2, and cntl = 6
```

That `PLL status= 2` is the line that exposes what happens next.

## Attempt One: The Textbook Fix (Software Says Locked)

The documented ISR 4000 step is to nominate the T1 as the chassis input source:

```text
configure terminal
 network-clock input-source 1 controller T1 0/1/0
 network-clock revertive
end
```

On the software side, everything looked great. `show network-clocks synchronization detail` reported `T0 : T1 0/1/0` selected with the asterisk, `Clock State : Frequency Locked`, and no signal-fail or alarm flags.

The slips didn't care. The next fresh interval had another slip at 92 seconds, right on the old cadence:

```text
  Data in current interval (92 seconds elapsed):
     0 Line Code Violations, 0 Path Code Violations
     1 Slip Secs, 0 Fr Loss Secs, 0 Line Err Secs, 0 Degraded Mins
     1 Errored Secs, 0 Bursty Err Secs, 0 Severely Err Secs, 0 Unavail Secs
```

Going back to the NIM showed the disagreement:

```text
PSTN-GW01#show platform hardware subslot 0/1 module device networkclock
 primary clock 0, secondary clock 255, ntwk_clk_selected Yes, ntwk_clk_participate Yes, current clock = 0
PLL status= 2, and cntl = 16
```

The NIM was now `selected`, but its PLL still reported status 2. IOS XE's clock-selection state machine said "Frequency Locked", while the hardware actually recovering the T1 clock still hadn't locked. If you only check `show network-clocks`, this looks finished. It isn't.

> **Heads-up on clearing counters:** I used fresh 15-minute intervals to judge each change. Depending on platform and release, `clear controller t1` can re-initialize the controller instead of just zeroing counters, which can bounce the PRI. On a busy production PRI, either confirm the behavior on your release first or just let the current interval roll over.

## Finding CSCvb01800 (and Amy Engineer's 2016 Post)

Searching for the software-locked, hardware-unlocked combination led to Cisco bug **CSCvb01800**, which covers how a NIM is (or isn't) brought into ISR 4000 backplane clocking. I tried pulling the bug details with my Cisco ID and hit the entitlement wall, which is nothing new on older voice defects.

The workaround was sitting in a 2016 post by [Amy Engineer](https://amyengineer.com/2016/10/21/bye-bye-2800s/), written back when 2800s were heading end-of-support. Her original write-up used the same input-source and participate commands I'd just tried. Then a TAC engineer pointed her to CSCvb01800, and she updated the post with two changes:

1. **Drop the `input-source` command.** Don't nominate the T1 as a chassis clock source.
2. **Enter `no network-clock synchronization participate 0/1`** even though `participate` doesn't appear in the config. It's a hidden default and doesn't show up in `show running-config all` either.

That pulls the NIM out of chassis backplane clock participation so it runs in its own clock domain and locks directly to the carrier's T1. Her expected output even showed `T0 : Internal`, the exact chassis state I'd started with—the difference is what the NIM hardware does underneath it.

<span class="image fit"><a href="/assets/images/isr4351-t1-pri-clocking-ties.svg" target="_blank" rel="noopener"><img src="/assets/images/isr4351-t1-pri-clocking-ties.svg" alt="Before-and-after diagram of Cisco ISR 4351 T1/PRI clocking ties showing subslot 0/1 NIM-1MFT-T1/E1 tied to the chassis backplane clock at PLL status 2 with slips before the change, and isolated into a standalone clock domain locked directly to the carrier T1 at PLL status 1 with zero slips after applying no network-clock synchronization participate 0/1" loading="lazy" decoding="async" width="1200" height="660" /></a></span>

## Applying the Workaround

### Check the Chassis Before Isolating a NIM

Taking a NIM out of backplane clock participation is only safe if nothing else in the chassis needs that NIM's clock. `show inventory` on this box showed:

| Subslot | Module | Clocking dependency |
|---|---|---|
| 0/0 | Built-in 3-port GE | None (Ethernet) |
| 0/1 | NIM-1MFT-T1/E1 with onboard PVDM4-32 | The only digital T1/E1 interface; recovers clock from the carrier |
| 0/2, 0/3 | NIM-2FXS/4FXOP | None (analog ports carry no line clock) |
| 0/4 | PVDM4-64 (motherboard) | Chassis DSP resources |

With exactly one digital T1/E1 NIM and its own onboard DSPs for the PRI, there was nothing else to share that clock with.

### Order Matters

IOS XE refuses to disable participation while the T1 is still a nominated source:

```text
PSTN-GW01(config)#no network-clock synchronization participate 0/1
% Slot 0 subslot 1 is the source of TO or T4 clock in use. Please unconfigure the source before disabling the slot. Command Aborted.
```

So the input-source line comes out first:

```text
configure terminal
 no network-clock input-source 1 controller T1 0/1/0
 no network-clock synchronization participate 0/1
 no network-clock revertive
end
```

`network-clock synchronization automatic` and `clock source line primary` stay in place.

## Validation

The NIM's PLL locked right away:

```text
PSTN-GW01#show platform hardware subslot 0/1 module device networkclock
 primary clock 0, secondary clock 255, ntwk_clk_selected No, ntwk_clk_participate No, current clock = 0
PLL status= 1, and cntl = 6
```

| Stage | Chassis T0 | NIM selected / participate | NIM PLL | Slips |
|---|---|---|---|---|
| Baseline | Internal | No / Yes | status 2 (unlocked) | One every 60–90 seconds |
| Input-source nominated | T1 0/1/0, "Frequency Locked" | Yes / Yes | status 2 (unlocked) | Unchanged (one at 92 seconds) |
| CSCvb01800 workaround | Internal | No / No | status 1 (locked) | 0 |

Then I watched the controller through a 5-minute check and a full 15-minute interval, well past the old 60 to 90 second cadence:

```text
PSTN-GW01#show controllers t1 0/1/0 | include elapsed|Slip|Errored
  Data in current interval (897 seconds elapsed):
     0 Slip Secs, 0 Fr Loss Secs, 0 Line Err Secs, 0 Degraded Mins
     0 Errored Secs, 0 Bursty Err Secs, 0 Severely Err Secs, 0 Unavail Secs
```

Closeout checks:

```text
show voice dsp group all
show startup-config | include network-clock
```

- All PVDM4 DSPs (0/1 onboard and 0/4 motherboard) were up with firmware loaded.
- After `write memory`, startup-config had `network-clock synchronization automatic` and `no network-clock synchronization participate 0/1`, so the fix survives a reload.
- A 24-hour spot check of the "Total Data" counters, covering a full day of call volume, is the last box to tick.

**Boundary warning:** This works cleanly because the chassis has one digital T1/E1 NIM. If an ISR 4000 has several T1/E1 NIMs that need to share one backplane clock, leaving participation disabled may not be the right answer. In that case, check the PLL state on every NIM and work it through TAC or a release with the CSCvb01800 fix, rather than copying this config.

## Clean T1, Same SCS Question

The ask was to fix the slips and the network clock, and that's done. The user's audio complaint is a separate question, and closing it out properly means proving where the audio goes bad, not assuming the T1 fix covered it.

Slips this frequent can cause the kind of clicks and gaps users report. But SCS in CMR data reflects concealment on the receiving endpoint, and plenty of things upstream of the gateway can cause that. The CMR records that kicked this off were captured *before* the T1 was clean, so they can't say anything about the line as it is now.

Next step is fresh test calls with packet captures at the network edge:

- **Outbound:** Is the user's audio clean when it reaches the gateway on its way out? If so, the internal path is fine for that direction.
- **Inbound:** Is the carrier's audio already damaged when it arrives at the gateway? If so, nothing inside the network will fix it.

That splits the problem into clear "where to look next" options:

- **Damaged inside:** step back hop by hop with packet captures across the internal path between the phone and the gateway.
- **Damaged on arrival:** escalate to the carrier for last-mile or upstream review, and keep managing the provider until it's resolved or proven to be outside anything we can affect, such as a far-end business's own problem.

## Lessons Learned

- **"Frequency Locked" in software isn't proof.** On ISR 4000 PRIs, `show platform hardware subslot <slot/subslot> module device networkclock` shows whether the NIM's PLL actually locked. Check it before calling a clocking change done.
- **Read the counter pattern before touching config.** Zero code violations with Slip Secs and Errored Secs matching 1:1 points at timing, not cabling.
- **Validate across intervals, not snapshots.** Slips every 60 to 90 seconds can hide in a 30-second spot check. A full 15-minute interval, then a 24-hour total, is what proves it.
- **Fixing the line isn't fixing the complaint.** A clean T1 removes one cause of SCS. Edge captures decide whether the next call goes to your network team or your carrier.
- **Write the field note anyway.** A huge shoutout to Amy Engineer here—her 2016 write-up beat Cisco's bug-entitlement wall by a decade and gave me the exact TAC-confirmed workaround I needed. Good field notes don't expire nearly as fast as we think; someone is going to hit the same quirk years later, and half the time that someone is your own future self.

## References

- [Amy Engineer: Bye, bye 2800s… (October 2016)](https://amyengineer.com/2016/10/21/bye-bye-2800s/): ISR 4000 PRI clocking syntax, the CSCvb01800 update, and the `no network-clock synchronization participate` workaround
- [Amy Engineer: network-clock synchronization automatic (tag archive)](https://amyengineer.com/tag/network-clock-synchronization-automatic/)
- [Cisco: Network Synchronization for the Cisco 4000 Series ISRs](https://www.cisco.com/c/en/us/td/docs/routers/access/4400/feature/guide/isr4400netclock.html)
- [Cisco Bug Search: CSCvb01800](https://bst.cloudapps.cisco.com/bugsearch/bug/CSCvb01800) (Cisco login and service entitlement required)
