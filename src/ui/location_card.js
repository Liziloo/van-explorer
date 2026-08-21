export function showLocationCard(data) {
  // Remove any existing card
  const existing = document.querySelector('.location-card');
  if (existing) existing.remove();

  const card = document.createElement('div');
  card.className = 'location-card';

  // Build content
  const name = data.name || 'Unknown';
  const category = data.category || '';
  const description = data.description || '';
  const funFacts = Array.isArray(data.funFacts) ? data.funFacts : [];
  const thingsToLookFor = Array.isArray(data.thingsToLookFor) ? data.thingsToLookFor : [];

  let html = `<h2>${name}</h2>`;
  if (category) html += `<p class="category">${category}</p>`;
  if (description) html += `<p class="description">${description}</p>`;

  if (funFacts.length > 0) {
    html += `<h3>Fun Facts</h3><ul>`;
    funFacts.forEach(fact => {
      html += `<li>${fact}</li>`;
    });
    html += `</ul>`;
  }

  if (thingsToLookFor.length > 0) {
    html += `<h3>Can you see it?</h3><ul>`;
    thingsToLookFor.forEach(item => {
      html += `<li>${item}</li>`;
    });
    html += `</ul>`;
  }

  html += `<button class="close-card">Close</button>`;

  card.innerHTML = html;

  // Close button handler
  card.querySelector('.close-card').addEventListener('click', () => {
    card.remove();
  });

  document.body.appendChild(card);
}
