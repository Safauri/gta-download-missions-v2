const crypto = require('crypto');
const fs = require('fs').promises;
const { createWriteStream, unlinkSync } = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const { Semaphore } = require('async-mutex');

function decrypt(data) {
    const rc4Key = Buffer.from([...Array(16).keys()].map(i => i + 1));
    const rc4 = crypto.createDecipheriv('rc4', rc4Key, null);

    const blockSizeBytes = rc4.update(data.slice(16, 20)).reverse();
    const blockSize = blockSizeBytes.readUInt32LE(0);

    const length = data.length - 20;
    const result = [];
    let start = 20;

    while (start < length) {
        const end = Math.min(length, start + blockSize);
        let block = rc4.update(data.slice(start, end));
        result.push(...block);
        start = end + 20;
    }

    return Buffer.from(result);
}

async function downloadAndDecryptFile(url, dest, retries = 3, delay = 1000) {
    const dir = path.dirname(dest);
    await fs.mkdir(dir, { recursive: true });
    
    const file = createWriteStream(dest);
    const protocol = url.startsWith('https') ? https : http;

    try {
        await new Promise((resolve, reject) => {
            protocol.get(url, response => {
                if (response.statusCode === 200) {
                    response.pipe(file).on('finish', resolve);
                } else {
                    reject(new Error(`Failed to download: ${url} (Status: ${response.statusCode})`));
                }
            }).on('error', err => reject(new Error(`Error downloading ${url}: ${err.message}`)));
        });

        const encryptedData = await fs.readFile(dest);
        const decryptedData = decrypt(encryptedData);
        await fs.writeFile(dest, decryptedData);
        console.log(`Downloaded and decrypted: ${dest}`);
    } catch (err) {
        console.error(`Error processing ${dest}: ${err.message}`);
        unlinkSync(dest);

        if (retries > 0 && !err.message.includes('EPERM')) {
            console.log(`Retrying in ${delay / 1000} seconds... (${retries} attempts left)`);
            await new Promise(resolve => setTimeout(resolve, delay));
            await downloadAndDecryptFile(url, dest, retries - 1, delay);
        }
    }
}

async function downloadAndDecryptFile(url, dest, retries = 3, delay = 1000) {
    const dir = path.dirname(dest);
    await fs.mkdir(dir, { recursive: true });
    
    const file = createWriteStream(dest);
    const protocol = url.startsWith('https') ? https : http;

    const download = () => new Promise((resolve, reject) => {
        protocol.get(url, response => {
            if (response.statusCode === 200) {
                response.pipe(file).on('finish', resolve);
            } else {
                reject(new Error(`Failed to download: ${url} (Status: ${response.statusCode})`));
            }
        }).on('error', err => reject(new Error(`Error downloading ${url}: ${err.message}`)));
    });

    try {
        await download();

        const encryptedData = await fs.readFile(dest);
        const decryptedData = decrypt(encryptedData);
        await fs.writeFile(dest, decryptedData);
        console.log(`Downloaded and decrypted: ${dest}`);
    } catch (err) {
        console.error(`Error processing ${dest}: ${err.message}`);

        if (retries > 0) {
            console.log(`Retrying in ${delay / 1000} seconds... (${retries} attempts left)`);
            await new Promise(resolve => setTimeout(resolve, delay));
            await downloadAndDecryptFile(url, dest, retries - 1, delay);
        } else {
            console.error(`Failed to process ${dest} after multiple attempts.`);
        }
    }
}


async function scanXML(filePath, maxConcurrentDownloads = 1) {
    const mainFolder = path.join(__dirname, 'missions');
    const semaphore = new Semaphore(maxConcurrentDownloads);
    const pattern = /<\/r><r c="([^"]+)"(?: p="1")?>/g;

    await fs.mkdir(mainFolder, { recursive: true });

    try {
        const data = await fs.readFile(filePath, 'utf8');
        const matches = [...data.matchAll(pattern)];
        
        if (matches.length === 0) {
            console.log('No matches found.');
            return;
        }

        const existingFiles = new Set();
        const missingFiles = new Set();
        const processedMissionIDs = new Set();

        console.log(`Found ${matches.length} occurrence(s) of c="[value]":`);
        await Promise.all(matches.map(async match => {
            const missionId = match[1];

            const missionFolder = path.join(mainFolder, missionId);
            console.log(`Processing mission ID: ${missionId}`);

            const filesToCheck = [
                { url: `http://tunables.gtao.us/cloud/11/cloudservices/ugc/gta5mission/${missionId}/1_0.jpg`, path: path.join(missionFolder, '1_0.jpg') },
                { url: `http://tunables.gtao.us/cloud/11/cloudservices/ugc/gta5mission/${missionId}/0_0_en.json`, path: path.join(missionFolder, '0_0_en.json') }
            ];

            await Promise.all(filesToCheck.map(async file => {
                const fileExists = await fs.access(file.path).then(() => true).catch(() => false);

                if (fileExists) {
                    existingFiles.add(file.path);
                } else {
                    missingFiles.add(file.path);
                    await semaphore.acquire();
                    try {
                        await downloadAndDecryptFile(file.url, file.path);
                    } finally {
                        semaphore.release();
                    }
                }
            }));
        }));

        console.log("Existing files:");
        existingFiles.forEach(file => console.log(`File already exists: ${file}`));

        console.log("Missing files (downloaded):");
        missingFiles.forEach(file => console.log(`Downloaded: ${file}`));

        console.log(`Total existing files: ${existingFiles.size}`);
        console.log(`Total missing files: ${missingFiles.size}`);
        console.log(`Total unique mission folders: ${processedMissionIDs.size}`);
    } catch (err) {
        console.error(`Error reading the file ${filePath}: ${err.message}`);
    }
}

scanXML('QueryContent_1.xml');
