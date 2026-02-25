/**
 * Glow Tools — Client-side password gate
 * 
 * Add this to any tool page:
 *   <script src="../auth.js"></script>
 * 
 * The page content stays hidden until the correct password is entered.
 * Password is stored in localStorage so you only enter it once per browser.
 * 
 * To change the password, update the PASS_HASH below.
 * Generate a new hash: open any browser console and run:
 *   btoa('your-new-password')
 */

(function () {
    // Base64-encoded password (not cryptographic security — just a gate)
    // Default password: "glowtools"
    const PASS_HASH = 'Z2xvd3Rvb2xz';
    const STORAGE_KEY = 'glow-tools-auth';

    // Check if already authenticated
    if (localStorage.getItem(STORAGE_KEY) === PASS_HASH) {
        return; // Already authenticated, show page normally
    }

    // Hide the page content
    document.documentElement.style.visibility = 'hidden';

    document.addEventListener('DOMContentLoaded', function () {
        // Create the overlay
        const overlay = document.createElement('div');
        overlay.id = 'auth-overlay';
        overlay.innerHTML = `
      <div style="
        position: fixed; inset: 0; z-index: 99999;
        background: #faf8f7;
        display: flex; align-items: center; justify-content: center;
        font-family: 'Urbanist', 'Inter', -apple-system, sans-serif;
      ">
        <div style="
          text-align: center; max-width: 360px; padding: 2rem;
        ">
          <div style="
            width: 64px; height: 64px; border-radius: 20px;
            background: #192734; color: #d7e278;
            font-size: 28px; font-weight: 800;
            display: flex; align-items: center; justify-content: center;
            margin: 0 auto 1.5rem;
          ">G</div>
          <h1 style="
            font-family: 'Urbanist', sans-serif;
            font-size: 1.5rem; font-weight: 700;
            color: #192734; margin: 0 0 0.5rem;
          ">Glow Tools</h1>
          <p style="
            color: #192734; opacity: 0.5;
            font-size: 0.9rem; margin: 0 0 1.5rem;
          ">Enter password to continue</p>
          <form id="auth-form" style="display: flex; gap: 0.5rem;">
            <input 
              type="password" 
              id="auth-password"
              placeholder="Password"
              autocomplete="current-password"
              style="
                flex: 1; padding: 0.75rem 1rem;
                border: 1px solid #ddecf7; border-radius: 12px;
                font-family: 'Inter', sans-serif; font-size: 0.9rem;
                color: #192734; background: #fff;
                outline: none;
              "
            />
            <button type="submit" style="
              padding: 0.75rem 1.25rem; border: none; border-radius: 12px;
              background: #192734; color: #fff;
              font-family: 'Urbanist', sans-serif; font-size: 0.8rem;
              font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
              cursor: pointer;
            ">Go</button>
          </form>
          <p id="auth-error" style="
            color: #cc6666; font-size: 0.8rem;
            margin-top: 0.75rem; display: none;
          ">Wrong password</p>
        </div>
      </div>
    `;

        document.body.appendChild(overlay);
        document.documentElement.style.visibility = 'visible';

        const form = document.getElementById('auth-form');
        const input = document.getElementById('auth-password');
        const error = document.getElementById('auth-error');

        input.focus();

        form.addEventListener('submit', function (e) {
            e.preventDefault();
            const attempt = btoa(input.value);
            if (attempt === PASS_HASH) {
                localStorage.setItem(STORAGE_KEY, PASS_HASH);
                overlay.remove();
            } else {
                error.style.display = 'block';
                input.value = '';
                input.focus();
                setTimeout(() => { error.style.display = 'none'; }, 2000);
            }
        });
    });
})();
