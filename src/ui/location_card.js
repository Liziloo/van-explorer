export function showLocationCard(poi) {
    const card = document.getElementById('location-card');
    card.innerHTML = `
        <h1>${poi.name}</h1>
        <h3>${poi.category.replace('_', ' ')}</h3>
        <p><strong>Fun Fact:</strong> ${poi.description}</p>
        <div style="background: #f0f0f0; padding: 15px; border-radius: 10px; margin: 15px 0;">
            <strong style="font-size: 1.6em;">Can you see it?</strong>
            <p style="font-size: 1.4em; font-weight: bold;">Look for: ${poi.name} nearby!</p>
        </div>
        <button class="close-btn" onclick="document.getElementById('location-card').style.display='none'">CLOSE</button>
    `;
    card.style.display = 'block';
}
