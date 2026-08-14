const generateBtn = document.getElementById('generateBtn');
const statusSpan = document.getElementById('status');
const resultDiv = document.getElementById('result');
const titleEl = document.getElementById('title');
const descriptionEl = document.getElementById('description');
const scriptEl = document.getElementById('script');
const tagsEl = document.getElementById('tags');
const videosEl = document.getElementById('videos');
const thumbnailImg = document.getElementById('thumbnail');
const uploadBtn = document.getElementById('uploadBtn');
const videoSelect = document.getElementById('videoSelect');
const privacySelect = document.getElementById('privacy');
const uploadResult = document.getElementById('uploadResult');

generateBtn.addEventListener('click', async () => {
  statusSpan.textContent = 'Generating…';
  resultDiv.style.display = 'none';
  try {
    const resp = await fetch('/api/generate', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({}) });
    const data = await resp.json();
    statusSpan.textContent = '';
    resultDiv.style.display = 'block';

    titleEl.textContent = data.title;
    descriptionEl.textContent = data.description;
    scriptEl.textContent = data.script;
    tagsEl.innerHTML = data.tags.map(t => `<span class="badge bg-secondary me-1">${t}</span>`).join('');
    thumbnailImg.src = data.thumbnail_url;
    videosEl.innerHTML = '';
    videoSelect.innerHTML = '';

    data.videoLinks.forEach((v, idx) => {
      const li = document.createElement('li');
      li.innerHTML = `<strong>${v.keyword}</strong>: <a href="${v.file_url}" target="_blank">${v.file_url}</a>`;
      videosEl.appendChild(li);

      const opt = document.createElement('option');
      opt.value = v.file_url;
      opt.text = `Source ${idx+1} (${v.keyword})`;
      videoSelect.appendChild(opt);
    });

    // If none, give a placeholder
    if (data.videoLinks.length === 0) {
      const li = document.createElement('li');
      li.textContent = 'No videos found (check PEXELS_API_KEY)';
      videosEl.appendChild(li);
    }
  } catch (err) {
    statusSpan.textContent = 'Generation failed';
    console.error(err);
  }
});

uploadBtn.addEventListener('click', async () => {
  const videoUrl = videoSelect.value;
  if (!videoUrl) {
    uploadResult.textContent = 'Select a video source to upload.';
    return;
  }
  const payload = {
    title: titleEl.textContent,
    description: descriptionEl.textContent,
    tags: Array.from(document.querySelectorAll('#tags .badge')).map(b => b.textContent),
    videoUrl,
    privacyStatus: privacySelect.value
  };
  uploadResult.textContent = 'Uploading… This may take a few minutes.';
  try {
    const resp = await fetch('/api/upload', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify(payload)
    });
    const data = await resp.json();
    if (resp.ok) {
      uploadResult.textContent = 'Upload complete: ' + JSON.stringify(data.youtubeResponse || data, null, 2);
    } else {
      uploadResult.textContent = 'Upload error: ' + (data.details || JSON.stringify(data));
    }
  } catch (err) {
    uploadResult.textContent = 'Upload failed: ' + err.message;
  }
});
