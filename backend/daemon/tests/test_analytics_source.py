import hashlib
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

import httpx
import yaml
from apscheduler.triggers.cron import CronTrigger

DAEMON_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DAEMON_DIR))

from fetcher import APIFetcher
from main import NewsDaemon

PDF = b'%PDF-1.4\nfixture for daemon integration\n%%EOF\n'
ORIGIN = 'http://analytics-source:8000'
SOURCE = {
    'name': 'ALFA_Analytics_Simulator', 'type': 'api',
    'url': ORIGIN + '/api/v1/reports', 'format': 'report_catalog',
    'page_size': 1, 'pdf': True, 'headers': {'Accept': 'application/json'},
    'url_env': 'ALFA_ANALYTICS_SOURCE_URL',
}


def report(document_id):
    return {
        'id': document_id, 'title': 'Обзор ' + document_id,
        'filename': document_id + '.pdf', 'description': None, 'published_at': None,
        'download_url': f'/api/v1/reports/{document_id}/download',
        'size_bytes': len(PDF), 'sha256': hashlib.sha256(PDF).hexdigest(),
    }


class AnalyticsSourceTests(unittest.TestCase):
    def fetcher(self, handler):
        fetcher = APIFetcher()
        fetcher.client.close()
        fetcher.client = httpx.Client(transport=httpx.MockTransport(handler))
        self.addCleanup(fetcher.client.close)
        return fetcher

    def daemon(self, fetcher):
        daemon = NewsDaemon.__new__(NewsDaemon)
        daemon.fetchers = {'api': fetcher}
        daemon.parser = Mock()
        daemon.parser.parse.return_value = 'Полный текст из PDF'
        daemon.client = Mock()
        return daemon

    def catalog_handler(self, documents, bad_document=None):
        def handle(request):
            if request.url.path == '/api/v1/reports':
                offset = int(request.url.params['offset'])
                limit = int(request.url.params['limit'])
                return httpx.Response(200, json={
                    'items': documents[offset:offset + limit], 'total': len(documents),
                    'limit': limit, 'offset': offset,
                })
            if request.url.path.endswith('/download'):
                self.assertEqual(request.headers['accept'], 'application/pdf')
                payload = PDF if bad_document not in request.url.path.split('/') else PDF + b'changed'
                return httpx.Response(200, content=payload, headers={'Content-Type': 'application/pdf'})
            return httpx.Response(404)
        return handle

    def test_source_config_is_unique_and_scheduled(self):
        sources = yaml.safe_load((DAEMON_DIR / 'sources.yaml').read_text(encoding='utf-8'))['sources']
        names = [source['name'] for source in sources]
        self.assertEqual(len(names), len(set(names)))
        source = next(item for item in sources if item['name'] == SOURCE['name'])
        self.assertEqual(source['format'], 'report_catalog')
        self.assertTrue(source['pdf'])
        CronTrigger.from_crontab(source['schedule'], timezone='UTC')

    def test_every_page_and_absolute_pdf_urls(self):
        calls = []
        handler = self.catalog_handler([report('one'), report('two')])

        def handle(request):
            calls.append(int(request.url.params['offset']))
            return handler(request)

        items = self.fetcher(handle).fetch(SOURCE['url'], SOURCE)
        self.assertEqual(calls, [0, 1])
        self.assertEqual(len(items), 2)
        self.assertEqual(items[1]['url'], ORIGIN + '/api/v1/reports/two/download')
        self.assertEqual(items[0]['content'], '')
        self.assertEqual(items[0]['published_at'], '')

    def test_downloaded_pdf_is_parsed_and_sent_instead_of_only_title(self):
        daemon = self.daemon(self.fetcher(self.catalog_handler([report('one'), report('two')])))
        daemon._process_source(SOURCE)
        self.assertEqual(daemon.parser.parse.call_count, 2)
        daemon.parser.parse.assert_called_with(PDF)
        self.assertEqual(daemon.client.post_news.call_count, 2)
        payload = daemon.client.post_news.call_args.args[0]
        self.assertIn('Полный текст из PDF', payload['raw_text'])
        self.assertEqual(payload['source_url'], ORIGIN + '/api/v1/reports/two/download')
        self.assertEqual(payload['source_name'], SOURCE['name'])

    def test_corrupt_pdf_skipped_without_stopping_other_documents(self):
        daemon = self.daemon(self.fetcher(self.catalog_handler([report('bad'), report('good')], bad_document='bad')))
        with self.assertLogs('main', level='ERROR'):
            daemon._process_source(SOURCE)
        daemon.parser.parse.assert_called_once_with(PDF)
        daemon.client.post_news.assert_called_once()
        self.assertTrue(daemon.client.post_news.call_args.args[0]['source_url'].endswith('/good/download'))

    def test_sha256_mismatch_is_rejected(self):
        document = report('one')
        document['sha256'] = '0' * 64
        daemon = self.daemon(self.fetcher(self.catalog_handler([document])))
        with self.assertLogs('main', level='ERROR'):
            daemon._process_source(SOURCE)
        daemon.parser.parse.assert_not_called()
        daemon.client.post_news.assert_not_called()

    def test_non_pdf_response_is_rejected(self):
        handler = self.catalog_handler([report('one')])

        def handle(request):
            return handler(request) if request.url.path == '/api/v1/reports' else httpx.Response(200, json={'error': 'not a PDF'})

        daemon = self.daemon(self.fetcher(handle))
        with self.assertLogs('main', level='ERROR'):
            daemon._process_source(SOURCE)
        daemon.parser.parse.assert_not_called()
        daemon.client.post_news.assert_not_called()

    def test_empty_docling_text_does_not_post_only_filename(self):
        daemon = self.daemon(self.fetcher(self.catalog_handler([report('one')])))
        daemon.parser.parse.return_value = ''
        with self.assertLogs('main', level='ERROR'):
            daemon._process_source(SOURCE)
        daemon.client.post_news.assert_not_called()

    def test_url_environment_override(self):
        observed = []
        handler = self.catalog_handler([report('one')])

        def handle(request):
            observed.append(request.url.host)
            return handler(request)

        daemon = self.daemon(self.fetcher(handle))
        with patch.dict(os.environ, {'ALFA_ANALYTICS_SOURCE_URL': 'http://127.0.0.1:8000/api/v1/reports'}):
            daemon._process_source(SOURCE)
        self.assertEqual(observed, ['127.0.0.1', '127.0.0.1'])
        self.assertTrue(daemon.client.post_news.call_args.args[0]['source_url'].startswith('http://127.0.0.1:8000/'))

    def test_empty_catalog(self):
        self.assertEqual(self.fetcher(self.catalog_handler([])).fetch(SOURCE['url'], SOURCE), [])

    def test_failed_page_does_not_return_partial_catalog(self):
        def handle(request):
            if request.url.params['offset'] == '0':
                return httpx.Response(200, json={'items': [report('one')], 'total': 2})
            return httpx.Response(503)

        with self.assertLogs('fetcher', level='ERROR'):
            self.assertEqual(self.fetcher(handle).fetch(SOURCE['url'], SOURCE), [])

    def test_duplicate_and_malformed_pages_do_not_loop(self):
        for bad_page in [
            {'items': [], 'total': 2}, {'items': [report('one')], 'total': -1},
            {'items': [report('one')], 'total': 2}, {'items': [{}], 'total': 1},
            {'items': [report('one')], 'total': 0},
        ]:
            with self.subTest(page=bad_page), self.assertLogs('fetcher', level='ERROR'):
                fetcher = self.fetcher(lambda request: httpx.Response(200, json=bad_page))
                self.assertEqual(fetcher.fetch(SOURCE['url'], SOURCE), [])

    def test_external_pdf_link_is_rejected(self):
        document = report('one')
        document['download_url'] = 'http://another-server/secret.pdf'
        with self.assertLogs('fetcher', level='ERROR'):
            self.assertEqual(self.fetcher(self.catalog_handler([document])).fetch(SOURCE['url'], SOURCE), [])

    def test_generic_api_mapping_is_unchanged(self):
        payload = {'articles': [{'headline': 'News', 'body': 'Text', 'link': 'https://example.org/news', 'date': '2026-10-25'}]}
        fetcher = self.fetcher(lambda request: httpx.Response(200, json=payload))
        self.assertEqual(fetcher.fetch('http://api.test/news', {}), [{
            'title': 'News', 'content': 'Text', 'url': 'https://example.org/news', 'published_at': '2026-10-25',
        }])


if __name__ == '__main__':
    unittest.main()
