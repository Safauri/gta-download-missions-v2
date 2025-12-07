
## Features

- XML scanner that parses mission IDs from an XML file. (to lazy to include the QueryContent.xml)
- Automatic file downloader.
- RC4 decryption using a fixed 16-byte key.
- Organized output saved in `missions/<missionId>/`.
- Retry system for failed downloads.
- Semaphore-controlled concurrency to manage simultaneous downloads.
