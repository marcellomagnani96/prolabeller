# ProLabeller {version}

Labelling software for AI training data: intraoperative video, VoTT 2.2.0 compatible, with SAM 2.1 assistance.

## Requirements
Mac with an Apple M chip (M1 or later), macOS 14 (Sonoma) or later, about 4 GB of free disk space (2.5 GB for the app,
plus the 1.5 GB installer while installing). No internet needed: everything, including the SAM 2.1 models, is in
the installer.

## Install
1. Open `ProLabeller-{version}.dmg` and drag **ProLabeller** onto **Applications**.
2. Open ProLabeller from Applications. The first time, macOS says it cannot verify the developer and that
   ProLabeller was not opened (ProLabeller is not signed with an Apple certificate). Open
   **System Settings → Privacy & Security**, scroll down to the message about ProLabeller, click **Open Anyway**,
   then confirm with your password or Touch ID. You do this once.
3. To update, install the new version over the old one: projects and settings stay.

In the app, **ProLabeller → Third-Party Licences…** lists the software it includes, and **Help → Show Log Files**
opens the folder with the log.

## What to expect
On an M-chip Mac the window opens in about 6 seconds. The AI model (SAM) loads the first time you use it, a few
seconds. Propagating labels takes about 1.5 seconds per frame with 6 structures (large model, Apple GPU).

## If something goes wrong
Help → **Show Log Files** opens the folder with `prolabeller.log`. Send that file to the authors (Marcello Magnani). The log
contains no images, but it may contain file paths and video file names: check them before sending if the names
identify patients.

## Uninstall
Drag ProLabeller from Applications to the Bin. Settings stay in `~/Library/Application Support/ProLabeller`
(delete that folder too to remove everything). Your projects are never touched.
