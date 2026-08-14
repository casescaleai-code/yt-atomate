// lib/ffmpeg-stitcher.js
const { default: PQueue } = require('p-queue');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');

// Simple in-process queue as a fallback/worker for environments without Redis.
// We will use Redis-based bullmq in production, but keep this as a safe fallback.

const queue = new PQueue({ concurrency: parseInt(process.env.QUEUE_CONCURRENCY || '1', 10) });

function genId() {
  return crypto.randomBytes(8).toString('hex');
}

async function downloadFile(url, destPath) {
  const axios = require('axios');
  const writer = fs.createWriteStream(destPath);
  const resp = await axios.get(url, { responseType: 'stream', timeout: 120000 });
  return new Promise((resolve, reject) => {
    resp.data.pipe(writer);
    let err = null;
    writer.on('error', e => { err = e; writer.close(); reject(e); });
    writer.on('close', () => { if (!err) resolve(); });
  });
}

async function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function stitchMp4s(inputs, output, { ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg', reencode = true } = {}) {
  // Strategy:
  // 1) Try concat demuxer: create a filelist.txt with paths and run ffmpeg -f concat -safe 0 -i filelist.txt -c copy output
  // 2) If that fails or reencode is requested, re-encode with H.264/AAC

  await ensureDir(path.dirname(output));
  const fileListPath = path.join(path.dirname(output), 'filelist.txt');
  fs.writeFileSync(fileListPath, inputs.map(p => `file '${path.resolve(p).replace(/'/g, "'\\''")}'`).join('\n'));

  // Try fast concat first
  try {
    await runFfmpeg([ '-y', '-f', 'concat', '-safe', '0', '-i', fileListPath, '-c', 'copy', output ], ffmpegPath);
    return output;
  } catch (err) {
    if (!reencode) throw err;
    // Re-encode path: transcode each input to a normalized temp file, then concat those
    const tmpFiles = [];
    try {
      for (let i = 0; i < inputs.length; i++) {
        const inp = inputs[i];
        const tmp = path.join(path.dirname(output), `norm_${i}_${path.basename(inp)}`);
        await runFfmpeg(['-y', '-i', inp, '-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-c:a', 'aac', '-b:a', '128k', tmp], ffmpegPath);
        tmpFiles.push(tmp);
      }
      // write new filelist
      const tmpList = path.join(path.dirname(output), 'filelist_norm.txt');
      fs.writeFileSync(tmpList, tmpFiles.map(p => `file '${path.resolve(p).replace(/'/g, "'\\''")}'`).join('\n'));
      await runFfmpeg([ '-y', '-f', 'concat', '-safe', '0', '-i', tmpList, '-c', 'copy', output ], ffmpegPath);
      // cleanup tmpFiles
      for (const t of tmpFiles) try { fs.unlinkSync(t); } catch(e){}
      try { fs.unlinkSync(tmpList); } catch(e){}
      return output;
    } catch (e) {
      // cleanup tmp files on error
      for (const t of tmpFiles) try { fs.unlinkSync(t); } catch(err){}
      throw e;
    }
  } finally {
    try { fs.unlinkSync(fileListPath); } catch(e){}
  }
}

function runFfmpeg(args, ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg') {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ['ignore','pipe','pipe'] });
    let stdout = '', stderr = '';
    proc.stdout.on('data', d => stdout += d.toString());
    proc.stderr.on('data', d => stderr += d.toString());
    proc.on('error', err => reject(err));
    proc.on('close', code => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(0,200)}`));
    });
  });
}

module.exports = {
  queue,
  genId,
  downloadFile,
  stitchMp4s,
  runFfmpeg,
};
