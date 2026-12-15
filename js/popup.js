var app = null;

$(document).ready(function() {
	DB.ready().then(function() {
		app = new App();
		app.init();
	}).catch(function(error) {
		console.error('DB init failed:', error);
	});
});
