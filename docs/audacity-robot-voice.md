# Recording a robot voice in Audacity (for game sound effects)

How we made the bosses' spoken lines in Maze Battle 3D: record your own voice, run it through a short chain of
Audacity effects, export one MP3 per phrase. No plug-ins needed. Written for **Audacity 4.0** (menu names differ a
little in older versions; if an effect is not where it says, look in **Legacy** or use the Effect menu's search).

Your own recording means no text-to-speech licence worry. (The first placeholder clips were made with Windows
text-to-speech; the script is in the Maze Battle 3D repo, `scripts/make-boss-voices.ps1`, and would overwrite your
recordings if run.)

## 1. Record all the phrases in one go

1. Choose your microphone in the toolbar and set it to **Mono**.
2. Press the red **Record** button.
3. Say each phrase, with about **2 seconds of silence between them**. Speak slowly and clearly, flat and a little
   monotone, like a machine: flat sounds more robotic than a lot of expression. Keep a laugh to about 2 seconds.
4. Press **Stop**.

Doing them all in one track means the effects are applied once to everything.

**Tip:** before applying any effect, select the track and press **Ctrl+D** to duplicate it. You keep the plain
recording, and you can try different settings on a copy without re-recording. **Ctrl+Z** undoes the last effect.

## 2. Apply the effects, in this order

Effects stay greyed out until something is selected: click the track or press **Ctrl+A** first, then apply each of
these to the whole recording. Every dialog has a **Preview** button: listen before you press Apply.

1. **Effect → Distortion and modulation → Tremolo** (the robot buzz; the most important step)
   - Waveform type: Sine
   - Starting phase: 0
   - Frequency: **68** Hz
   - Wet level: **100** (there is no "depth" box in 4.0; wet level does that job). If the words become hard to
     understand, use about 70.

2. **Legacy → Legacy limiter** (the gritty edge: pushing the voice past the limit clips it)
   - Type: Hard Clip
   - Input Gain (mono/Left): **10** (the maximum; the Right channel box does not matter for a mono recording)
   - Limit to (dB): -3, Hold: 10 ms, Apply Make-up Gain: No
   - Press Apply, then **Effect → Repeat Legacy limiter** once more for a second pass. Two passes is a hard, harsh
     robot; three or more turns into crackly noise. Stop when it is gritty but the words are still clear.

3. **Effect → Delay and reverb → Delay** (a metallic ring: this is Audacity's old "Echo")
   - Delay type: Regular
   - Delay level per echo: **-6** dB
   - Delay time: **0.015** seconds (15 ms: so short that the repeats blend into one ring instead of an echo)
   - Pitch change per echo: 0 semitones
   - Number of echoes: **5**
   - Allow duration to change: **Yes** (so the tail of the last phrase is not cut off)
   - It should sound like talking inside a metal pipe. If you can hear separate repeats like a canyon, the delay time
     is too long. Too strong: 3 echoes or -10 dB.

4. **Effect → EQ and filters → Bass and Treble** (brightness)
   - Bass: **-6** dB
   - Treble: **+8** dB
   - Output volume: 0 dB
   - Auto-adjust volume to preserve loudness: off

5. **Effect → Volume and compression → Normalize**: to **-3.0** dB. (Optionally run **Compressor** with its default
   settings first.)

### Doing all five steps with one click (a macro)

A macro replays the whole chain on the selected audio, so you do not have to enter the numbers each time. Audacity
3.x has this under **Tools → Macro Manager**. Audacity 4.0 does not have macros yet; they are planned for 4.1. Until
then, either do the steps by hand or use Audacity 3.7 for this.

**Build it once:**

1. **Tools → Macro Manager**, click **New** and name it `Robot voice`.
2. Click **Insert** for each command, in this order:
   1. Select All (so the macro always works on the whole track)
   2. Tremolo
   3. Legacy limiter
   4. Legacy limiter again (this is the "second pass" in step 2)
   5. Delay
   6. Bass and Treble
   7. Normalize
3. Select each command and click **Edit Parameters**, then enter the values from the five steps above (Tremolo 68 Hz,
   wet level 100; limiter hard clip, input gain 10; Delay 0.015 s, 5 echoes, -6 dB; Bass -6, Treble +8; Normalize to
   -3 dB).
4. Click **Save**.

**Use it:** record your phrases, optionally press **Ctrl+D** to keep a plain copy, then choose
**Tools → Apply Macro → Robot voice**.

Notes:

- Some effects (Delay and the Legacy limiter especially) word their parameters differently in a macro than in their
  normal dialog. The first time, compare the result by ear against a hand-made version.
- A macro only runs effects. Selecting each phrase and exporting it (section 3) is still done by hand.
- The effect names and dialogs in Audacity 3.x may differ a little from the 4.0 steps above. Once 4.1 has macros, the
  same steps should apply there.

### If it is not gritty or robotic enough

We measured two reference robot-voice clips from freesound.org and compared them with ours. Both are a natural-pitch
voice (not slowed down) with a buzz and a lot of noisy, bright sound at the top. To get closer, try, one change at a
time:

- Tremolo **Frequency 40** instead of 68 (one reference measured about 41 Hz, the other about 68 Hz).
- Bass lower (**-12** dB) and Treble higher (**+12** dB): less boom, more hiss.
- **Legacy → Distortion** instead of (or as well as) the limiter: it has several types (fuzz, overdrive...); preview
  them and pick the one with the most buzzy "hash" that still leaves the words clear.
- **Effect → Distortion and modulation → Vocoder**, on its own, on a copy of the plain voice.
- Do not pitch the voice down much: it slows the voice and makes it sound like a slowed-down demon, not a robot.

## 3. Export each phrase

1. Drag across **one** phrase to select it, with a little silence either side of it. Do not cut into the words and
   do not add a fade-out (a fade started inside the words and cut them off in an early version).
2. **File → Export**, choosing to export the **selected audio** only. Otherwise you get the whole recording as one
   long file.
3. Settings: **MP3**, **Mono**, sample rate 48000 Hz, quality Standard 170-210 kbps. Leave "Trim blank space before
   first clip" off. (Each clip is only 2-3 seconds, so the files are small.)
4. Type the file name and click **Save**, **then click Export**. (You must press both: the first time, only Save was
   pressed and no file was written.)
5. Repeat for the next phrase.

Then check that the file really exists in the folder you chose; Audacity remembers the last export folder, which may
not be the one you want.

## 4. Put them in the game (Maze Battle 3D)

The files must have exactly these names and go in `public/assets/audio/sfx/` in the game's repo:

| File | When it plays | Text |
|---|---|---|
| `robot-boss1-die.mp3` | boss 1 is at zero health and kneeling | "Oh no!" |
| `robot-boss2-die.mp3` | boss 2 is at zero health and kneeling | "System failure." |
| `robot-boss1-kills.mp3` | boss 1 kills the player | "Ha, ha, ha, ha!" |
| `robot-boss2-kills.mp3` | boss 2 kills the player | "You were nothing." |

No code change is needed: the sound list (`src/game3d/sfxConfig.ts`) already points at those names, and each entry has
its own `volume` (currently 1.17, so 30% above the first 0.9) that can be changed there without touching the audio
file. On top of those, the game plays every voice line 30% louder (`VOICE_BOOST` in `src/game3d/Sfx.ts`). The game waits for a death line to finish before the boss explodes, so a longer or shorter recording just works.
Keep each line to about 1-3 seconds, and normalise to -3 dB: the laugh peaked at 0 dB and could crackle when made
louder in the game.
