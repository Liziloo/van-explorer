/**
 * image_picker.js — Parent Manager image picker (Vanilla ES6+).
 *
 * renderImagePicker(container, { targetType, targetId, images, onChanged }):
 *   - Lists the images bound to one target (img[targetType] === targetId) as
 *     <img src="/api/images/:id/thumb"> thumbnails with a Delete button
 *     (confirm + DELETE /api/images/:imageId).
 *   - File upload: <input type="file" accept="image/*"> →
 *     FormData(image + [targetType]) via apiUpload('/api/images', formData).
 *   - External URL: text input → apiPost('/api/images', { ext_url, [targetType] }).
 *   - Errors are shown inline with errorText(err); onChanged() refreshes the parent.
 */

import { apiDelete, apiPost, apiUpload } from '../services/api_client.js';
import { errorText } from '../auth/auth_ui.js';

function targetImages(images, targetType, targetId) {
    return (images || []).filter((img) => img[targetType] === targetId);
}

function thumbnailCard(img) {
    return `<li class="ip-thumb-card" data-image-id="${img.id}">
        <img src="/api/images/${img.id}/thumb" alt="Image ${img.id}" loading="lazy">
        <button type="button" class="ip-btn ip-btn--danger" data-image-del="${img.id}">Delete</button>
    </li>`;
}

export function renderImagePicker(container, { targetType, targetId, images, onChanged } = {}) {
    if (!container) throw new TypeError('renderImagePicker requires a container element');
    if (!targetType) throw new TypeError('renderImagePicker requires a targetType');

    const refresh = () => { if (typeof onChanged === 'function') onChanged(); };
    const setStatus = (msg) => { const s = container.querySelector('.ip-status'); s.textContent = msg; s.hidden = !msg; };

    container.classList.add('ip-picker');
    container.innerHTML = `<p class="ip-status" role="alert" hidden></p>
        <ul class="ip-thumbs">${targetImages(images, targetType, targetId).map(thumbnailCard).join('') || '<li class="ip-thumbs__empty">No images yet.</li>'}</ul>
        <div class="ip-upload">
            <label class="ip-btn">Upload file <input type="file" accept="image/*" class="ip-file-input"></label>
            <form class="ip-url-form" novalidate>
                <input type="url" name="ext_url" placeholder="https://example.com/photo.jpg" required>
                <button type="submit" class="ip-btn">Add URL</button>
            </form>
        </div>`;

    container.addEventListener('click', async (event) => {
        const delBtn = event.target.closest('[data-image-del]');
        if (!delBtn) return;
        event.stopPropagation();
        const id = Number(delBtn.dataset.imageDel);
        if (!window.confirm('Delete this image?')) return;
        try {
            await apiDelete(`/api/images/${id}`);
            refresh();
        } catch (err) {
            setStatus(errorText(err));
        }
    });

    container.querySelector('.ip-file-input').addEventListener('change', async (event) => {
        const file = event.target.files && event.target.files[0];
        event.target.value = '';
        if (!file) return;
        const formData = new FormData();
        formData.append('image', file);
        formData.append(targetType, targetId);
        try {
            await apiUpload('/api/images', formData);
            refresh();
        } catch (err) {
            setStatus(errorText(err));
        }
    });

    container.querySelector('.ip-url-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const form = event.target;
        const url = form.elements.ext_url.value.trim();
        if (!url) { setStatus('Please enter an image URL.'); return; }
        const submit = form.querySelector('[type=submit]');
        submit.disabled = true;
        try {
            await apiPost('/api/images', { ext_url: url, [targetType]: targetId });
            form.reset();
            refresh();
        } catch (err) {
            setStatus(errorText(err));
        } finally {
            submit.disabled = false;
        }
    });
}

export default renderImagePicker;