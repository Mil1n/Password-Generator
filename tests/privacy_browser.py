"""Privacy Studio entry-point smoke (synthetic files only, no external traffic).
Run with BASE_URL, optional CHROMIUM_PATH and Playwright installed.
"""
import os
import hashlib
import time
from playwright.sync_api import sync_playwright,expect
from urllib.parse import urlparse

base=os.environ.get('BASE_URL','http://127.0.0.1:5173/')
fixture=b'Privacy Studio fixture\x00\xff'
expected=hashlib.sha256(fixture).hexdigest()
tabs=['files','aliases','audit','hash','academy']

def storage(page):
    return page.evaluate('Object.fromEntries(Object.entries(localStorage))')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
    for width in (320,390,1440):
        ctx=browser.new_context(viewport={'width':width,'height':900})
        page=ctx.new_page()
        errors=[];external=[]
        ctx.on('page',lambda p:p.on('pageerror',lambda e:errors.append(str(e))))
        page.on('pageerror',lambda e:errors.append(str(e)))
        ctx.route('https://**/*',lambda route:(external.append(route.request.url),route.abort()))
        page.goto(base)
        expect(page.locator('#password')).not_to_be_empty()
        page.evaluate("localStorage.setItem('milinpass-vault-v1','synthetic-test-sentinel'); localStorage.setItem('milinpass-history','synthetic-test-sentinel')")
        original=storage(page)
        with ctx.expect_page() as popup:
            page.locator('.privacy-studio-link').click()
        studio=popup.value
        studio.wait_for_load_state('domcontentloaded')
        expect(studio.locator('#privacy-files')).to_be_visible()
        # Real encryption gate on local source vs shared/nested portal.
        local=urlparse(studio.url).path=='/privacy.html'
        if local:
            files=studio.locator('#privacy-files')
            expect(files.locator('input[type=password]').first).to_be_visible()
            # Synthetic data only. Explicit encryption/download and authenticated round trip.
            if width==390:
                import pathlib
                passphrase='synthetic fixture only 123'
                files.locator('input[type=file]').set_input_files({'name':'test.bin','mimeType':'application/octet-stream','buffer':fixture})
                files.locator('input[type=password]').nth(0).fill(passphrase)
                files.locator('input[type=password]').nth(1).fill(passphrase)
                files.locator('button[type=submit]').click()
                download_button=files.locator('.privacy-file-actions button').nth(1)
                expect(download_button).to_be_enabled(timeout=12000)
                expect(files.locator('input[type=password]').first).to_have_value('')
                with studio.expect_download() as downloaded:
                    download_button.click()
                encrypted=pathlib.Path(downloaded.value.path()).read_bytes()
                assert encrypted.startswith(b'MPFILE01') and fixture not in encrypted
                files.locator('select').select_option('decrypt')
                files.locator('input[type=file]').set_input_files({'name':'test.mpf','mimeType':'application/octet-stream','buffer':encrypted})
                files.locator('input[type=password]').first.fill('wrong fixture passphrase')
                files.locator('button[type=submit]').click()
                expect(files.locator('.privacy-file-status')).to_contain_text('Неверная',timeout=12000)
                expect(download_button).to_be_disabled()
                files.locator('input[type=password]').first.fill(passphrase)
                files.locator('button[type=submit]').click()
                expect(download_button).to_be_enabled(timeout=12000)
                with studio.expect_download() as decrypted:
                    download_button.click()
                assert pathlib.Path(decrypted.value.path()).read_bytes()==fixture
                print('Local synthetic encryption/decryption, wrong password and download passed')
        else:
            assert studio.locator('#privacy-files input[type=password]:enabled').count()==0
        for tab in tabs:
            studio.locator('#privacy-tab-'+tab).click()
            expect(studio.locator('#privacy-'+tab)).to_be_visible()
            assert studio.locator('#privacy-'+tab).inner_text().strip(),tab
            assert studio.evaluate('document.documentElement.scrollWidth <= innerWidth+2'),tab
        studio.locator('#privacy-tab-academy').press('Home')
        expect(studio.locator('#privacy-files')).to_be_visible()
        studio.locator('#privacy-tab-files').press('ArrowRight')
        expect(studio.locator('#privacy-aliases')).to_be_visible()
        studio.locator('#privacy-aliases button[type=submit]').click()
        expect(studio.locator('.alias-list li')).to_have_count(5)
        names=studio.locator('.alias-list code').all_text_contents()
        assert len(set(names))==5 and all(len(n)==12 for n in names)
        studio.locator('#privacy-tab-hash').click()
        assert studio.locator('.alias-list li').count()==0
        panel=studio.locator('#privacy-hash')
        panel.locator('input[type=file]').set_input_files({'name':'test.bin','mimeType':'application/octet-stream','buffer':fixture})
        expect(panel.locator('textarea')).to_have_value('')
        panel.locator('.privacy-hash-actions button').first.click()
        expect(panel.locator('textarea')).to_have_value(expected)
        panel.locator('input[type=text]').fill(expected)
        panel.locator('button').last.click()
        expect(panel.locator('.privacy-hash-comparison')).to_have_attribute('data-result','match')
        studio.locator('#privacy-tab-audit').click()
        audit=studio.locator('#privacy-audit')
        expect(audit.locator('select')).to_have_count(14)
        audit.locator('select').first.select_option('yes')
        expect(audit.locator('progress')).to_have_attribute('value','1')
        studio.locator('#privacy-tab-academy').click()
        academy=studio.locator('#privacy-academy')
        academy.locator('.pa-primary').click()
        expect(academy.locator('.pa-option').first).to_be_visible()
        academy.locator('.pa-option').first.click()
        expect(academy.locator('.pa-feedback')).to_be_visible()
        expect(academy.locator('.pa-progress')).to_have_attribute('value','1')
        studio.locator('#privacy-tab-audit').click()
        expect(audit.locator('select').first).to_have_value('yes')
        studio.locator('#privacy-tab-academy').click()
        expect(academy.locator('.pa-progress')).to_have_attribute('value','1')
        assert panel.locator('input[type=file]').evaluate('(e)=>e.files.length')==0
        expect(panel.locator('textarea')).to_have_value('')
        studio.locator('#privacy-language').select_option('en')
        expect(studio.locator('html')).to_have_attribute('lang','en')
        studio.locator('#privacy-tab-aliases').click()
        expect(studio.locator('#privacy-tab-aliases')).to_contain_text('Aliases')
        studio.locator('#privacy-language').select_option('uk')
        expect(studio.locator('html')).to_have_attribute('lang','uk')
        studio.locator('#privacy-theme').select_option('light')
        expect(studio.locator('html')).to_have_attribute('data-theme','light')
        # All existing password settings/history unchanged by Studio.
        assert storage(studio)==original
        assert not errors,errors
        assert not external,external
        studio.evaluate('navigator.serviceWorker.ready')
        # A newly opened noopener tab can finish its first navigation before
        # the worker claims clients. One online reload is the normal transition.
        if not studio.evaluate('() => Boolean(navigator.serviceWorker.controller)'):
            studio.reload(wait_until='domcontentloaded')
        for _ in range(80):
            if studio.evaluate('() => Boolean(navigator.serviceWorker.controller)'):
                break
            time.sleep(.1)
        else:
            raise AssertionError('Service worker did not control Privacy Studio')
        ctx.set_offline(True)
        studio.reload(wait_until='domcontentloaded')
        expect(studio.locator('#privacy-tab-aliases')).to_be_visible()
        studio.locator('#privacy-tab-aliases').click()
        studio.locator('#privacy-aliases button[type=submit]').click()
        expect(studio.locator('.alias-list li')).to_have_count(5)
        studio.locator('#privacy-tab-hash').click()
        panel=studio.locator('#privacy-hash')
        panel.locator('input[type=file]').set_input_files({'name':'test.bin','mimeType':'application/octet-stream','buffer':fixture})
        panel.locator('.privacy-hash-actions button').first.click()
        expect(panel.locator('textarea')).to_have_value(expected)
        assert not errors,errors
        assert not external,external
        ctx.close()
        print(f'{width}px: generator entry, five panels, local gate, aliases/hash, clear on leave, languages/theme, storage isolation and offline passed')
    browser.close()
