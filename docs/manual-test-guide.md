# Manual test guide (demo database)

Uses a throwaway database `orbit_demo` on local Mongo, local file storage, no Cloudinary.
Your real data in `business_orbit` is not touched.

## Run it

Stop any running `next dev` first (Next allows one per folder), then in PowerShell:

```powershell
cd "D:\Web Development\Poppy Pie\workflow-automation"
$env:MONGO_DB='orbit_demo'; $env:CLOUDINARY_URL=''; $env:CLOUDINARY_CLOUD_NAME=''; $env:CLOUDINARY_API_KEY=''; $env:CLOUDINARY_API_SECRET=''
npm run dev
```

Open http://localhost:3000. To start over with clean data, run the same `$env:` lines in a
PowerShell window, add `$env:SEED_PASSWORD='orbit1234'`, then `npm run seed -- --reset`
(safe only because `MONGO_DB` is `orbit_demo`).

## Accounts (password for all: `orbit1234`)

| Who | Email | Access | Holds |
| --- | --- | --- | --- |
| Nitin | nitin@businessorbit.in | Admin | administrator, management |
| Tanu | tanu@businessorbit.in | Manager | content owner, final approver |
| Harnoor | harnoor@businessorbit.in | Employee | sales (raises proposals) |
| Ananya | ananya@businessorbit.in | Employee | designer, QC owner, video editor |

## Flows

### 1. Start a workflow (Harnoor)
1. Sign in as Harnoor, My Work, **Start a workflow**.
2. The process box says "Choose a process…". Click **Start it** with nothing chosen: you are told to choose one.
3. Choose Proposal Creation, leave the name empty, **Start it**: you are asked to name it.
4. Fill name `Test Co` and a sentence in "What do you need?". Start it.
5. The first task opens. Check: your note is the first comment and appears in Activity history.
6. Fill the form with contact email `client@testco.example`, complete the stage.

### 2. Work moves to the right people (Tanu, Ananya)
1. Tanu: Deliverables Discussion, then Proposal Content. Complete each.
2. Ananya: My Work, **Needs action** lists her upcoming tasks too (not only ones already started). Do Design & Formatting (upload a file), then Quality Check.

### 3. Final approval and rework (Tanu, then Ananya)
1. Tanu: Final Approval. **Request changes** with no comment: refused. Add a comment, request again.
2. Ananya: Design & Formatting now shows "Revision 2" and a box "Tanu asked for changes" with the comment, above the instructions.
3. Ananya re-uploads and completes; QC, then Tanu approves.

### 4. Client Dispatch prefill (Harnoor)
1. Harnoor: Client Dispatch task. **Recipient email** is already filled with `client@testco.example` (from stage 1). Edit it to confirm you can override.
2. Complete: the workflow finishes.

### 5. Admin (Nitin)
1. Admin page: add a person. A refusal such as a duplicate email keeps what you typed. Role checkboxes show role names.
2. Deactivate and reactivate someone; edit a role; make a new workflow draft in Workflows.
3. Sign in as Harnoor and open `/admin`: you land on "You do not have access", which now has **Sign in as someone else**.

## Known and intended
- Ananya holds both Design and QC in the seed on purpose, so the same person does both stages.
- The prefill source is set in the template (Proposal Creation's dispatch email); the workflow builder does not edit it yet.
- Live notifications use the 60s poll under `next dev`; the WebSocket only works on Vercel.
