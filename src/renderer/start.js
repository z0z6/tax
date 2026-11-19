'use strict';
/* global init, applyTheme, state */
// Uruchomienie interfejsu (po załadowaniu wszystkich widoków).
init().then(() => applyTheme(state.settings.ui.theme)).catch((e) => { console.error(e); document.getElementById('content').textContent = 'Błąd uruchamiania: ' + e.message; });
