const $ = (id) => document.getElementById(id);

function setMsg(text, type) {
    $('msg').textContent = text || '';
    $('msg').className = type || '';
}

function showLoggedIn(session) {
    $('loginBox').style.display = 'none';
    $('loggedInBox').style.display = 'block';
    $('loggedInNip').textContent = session.nama || session.nip;
    $('loggedInKantor').textContent = session.kantorId || '-';
    $('inpTahun').value = session.tahun || new Date().getFullYear();
}

function showLoggedOut() {
    $('loginBox').style.display = 'block';
    $('loggedInBox').style.display = 'none';
}

async function refreshUiFromSession() {
    chrome.runtime.sendMessage({ type: 'GET_SESSION' }, (res) => {
        if (res && res.ok && res.session) {
            showLoggedIn(res.session);
        } else {
            showLoggedOut();
        }
    });
}

$('btnLogin').onclick = () => {
    const nip = $('inpNip').value.trim();
    const password = $('inpPassword').value;
    if (!nip || !password) {
        setMsg('NIP dan password harus diisi.', 'error');
        return;
    }

    $('btnLogin').disabled = true;
    $('btnLogin').textContent = 'Login...';
    setMsg('');

    chrome.runtime.sendMessage({ type: 'LOGIN', nip, password }, (res) => {
        $('btnLogin').disabled = false;
        $('btnLogin').textContent = 'Login';
        if (chrome.runtime.lastError) {
            setMsg(chrome.runtime.lastError.message, 'error');
            return;
        }
        if (res && res.ok) {
            setMsg('Login berhasil.', 'success');
            $('inpPassword').value = '';
            refreshUiFromSession();
        } else {
            setMsg(res?.error || 'NIP atau password salah.', 'error');
        }
    });
};

$('btnLogout').onclick = () => {
    chrome.runtime.sendMessage({ type: 'LOGOUT' }, () => {
        showLoggedOut();
        setMsg('Sudah logout.', 'success');
    });
};

$('btnRefresh').onclick = () => {
    setMsg('Menyegarkan data kegiatan...', '');
    chrome.runtime.sendMessage({ type: 'CHECK_ST_CODES', stCodes: [], forceRefresh: true }, (res) => {
        if (res && res.ok) {
            setMsg('Data kegiatan sudah disegarkan.', 'success');
        } else {
            setMsg(res?.error || 'Gagal menyegarkan.', 'error');
        }
    });
};

$('btnSimpanTahun').onclick = () => {
    const tahun = $('inpTahun').value;
    if (!tahun) { setMsg('Isi tahun dulu.', 'error'); return; }
    chrome.runtime.sendMessage({ type: 'SET_TAHUN', tahun }, (res) => {
        if (res && res.ok) setMsg(`Tahun anggaran diset ke ${tahun}.`, 'success');
        else setMsg('Gagal menyimpan tahun.', 'error');
    });
};

refreshUiFromSession();
