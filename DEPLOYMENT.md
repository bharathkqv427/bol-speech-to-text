# Deployment guide

This application needs a container host and PostgreSQL. The steps below use Render; account setup, pricing, available plans, and provider limits may change. Keep all secrets out of GitHub. Do not upload `.env`, local databases, model caches, or credentials.

## 1. Publish the code on GitHub

1. Sign in to GitHub and create a new **public**, empty repository named `bol-speech-to-text`. Do not initialize it with a README, license, or .gitignore.
2. Open PowerShell in this project folder and run these commands, replacing `YOUR_USERNAME` with your actual GitHub username:

```powershell
git add .
git commit -m "Build multilingual transcription workspace"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/bol-speech-to-text.git
git push -u origin main
```

3. Follow Git's browser sign-in prompt if requested. Open `https://github.com/YOUR_USERNAME/bol-speech-to-text` and confirm all project files appear. If Git says `origin` already exists, inspect it with `git remote -v` before changing anything.

## 2. Deploy on Render

1. Sign in to Render and connect your GitHub account.
2. Create a PostgreSQL database. Choose a region and a plan that fits your budget; wait until the database is available. Copy its **internal database URL** from the database page. Never place it in a public repository or the submission email.
3. Create a **Web Service**, select the GitHub repository and the same region as the database. Select **Docker** as the runtime. Pick an instance with enough memory for the model; 2 GB is a reasonable starting point but is not verified for this app. Review the displayed cost before creating paid services.
4. Under environment variables, add `DATABASE_URL` with the copied internal URL, `WHISPER_MODEL` with `base`, `WHISPER_DEVICE` with `cpu`, and `WHISPER_COMPUTE_TYPE` with `int8`. The app accepts Render's normal `postgresql://` URL. Do not manually set `PORT` unless the provider requires it.
5. Deploy and watch build and runtime logs. Open the generated HTTPS URL. The first transcription downloads the model, which can take several minutes. If the service runs out of memory, check the logs and increase the instance size or try `WHISPER_MODEL=tiny` (faster, but less accurate), then redeploy. Provider free tiers may sleep or expire; check current provider limits before relying on them.

## 3. Verify before sending

1. On the deployed HTTPS page in Chrome or Edge, allow the microphone and record a sentence mixing Hindi and English for at least 10 seconds. Stop and wait for processing. Check that text appears; correct any mistakes and save it.
2. Reload the page and confirm the saved item remains. Open it, edit it, save, reload again, and confirm the edit. Delete the test item and verify it disappears. Test search and copy.
3. Check `/api/health` on the deployed origin. This checks database connectivity but does not prove the model has loaded; the recording test is required.
4. Verify the GitHub link and application link in a private browser window. Note: the application currently has no login; all visitors share the same transcript history and can edit or delete it. Use only non-sensitive test text and remove the deployment after the assessment or add authentication and authorization before handling private data.
5. Complete the personal answers in `SUBMISSION.md`, attach your updated resume, and send only after both URLs work.
