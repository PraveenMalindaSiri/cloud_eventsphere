/* exported handler */
function handler(event) {
  var request = event.request;
  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    request.uri === '/auth/callback'
  ) {
    request.uri = '/index.html';
  }
  return request;
}
