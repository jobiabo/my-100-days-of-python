# Project commencement checklist

## Before coding
- [ ] Create Git repository: `personal-digital-library`
- [ ] Add README and docs folder
- [ ] Commit requirements blueprint and ADR
- [ ] Confirm Python and Node.js versions
- [ ] Create `.gitignore` and `.env.example`
- [ ] Decide initial supported browser(s)

## Foundation milestone
- [ ] Create React + TypeScript frontend
- [ ] Create Flask backend
- [ ] Add `/api/health` endpoint
- [ ] Configure frontend API base URL via environment variable
- [ ] Add frontend and backend test commands
- [ ] Add IndexedDB abstraction (do not scatter raw DB calls through UI)
- [ ] Add local document storage abstraction
- [ ] Implement create/list/update/delete for document metadata
- [ ] Verify records survive refresh and offline restart

## Import milestone
- [ ] File picker accepts PDF/DOCX/TXT only
- [ ] Validate MIME, extension, size, and file signature where practical
- [ ] Compute SHA-256
- [ ] Detect duplicate content
- [ ] Save file bytes locally
- [ ] Extract metadata/text
- [ ] Handle corrupt/unsupported files with clear errors
