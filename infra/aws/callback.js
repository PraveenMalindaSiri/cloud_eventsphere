/* exported handler */
function handler(event) {
  var request = event.request;
  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    (request.uri === '/auth/callback' ||
      request.uri === '/organiser' ||
      request.uri === '/my-bookings' ||
      request.uri === '/register')
  ) {
    request.uri = '/index.html';
  }
  return request;
}
