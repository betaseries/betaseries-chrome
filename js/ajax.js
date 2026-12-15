var ajax = {
	url_api: "https://api.betaseries.com",
	site_url: "https://www.betaseries.com",
	key: "6db16a6ffab9",
	get: function(category, params, successCallback, errorCallback) {
		params = params || '';

		var member = DB.get('session', {});
		var token = member && member.token ? '&token=' + member.token : '';

		// show loading icon
		$('#sync img').attr('src', '../img/sync.gif');

		var query = 'key=' + this.key;
		if (params) {
			query += '&' + params.replace(/^&/, '');
		}
		query += token;

		// ajax request
		$.ajax({
			type: 'GET',
			url: this.url_api + category + '?' + query,
			dataType: 'json',

			success: function(data) {
				$('#sync img').attr('src', '../img/sync.png');

				if (typeof successCallback === 'function') {
					successCallback(data);
				}
			},

			error: function() {
				$('#sync img').attr('src', '../img/sync.png');

				if (typeof errorCallback === 'function') {
					return errorCallback();
				}
			}
		});
	},
	post: function(category, params, successCallback, errorCallback) {
		params = params || '';

		var member = DB.get('session', null);
		var token = member && member.token ? '&token=' + member.token : '';

		// show loading icon
		$('#sync img').attr('src', '../img/sync.gif');

		// ajax request
		$.ajax({
			type: 'POST',
			url: this.url_api + category + '.json',
			data: 'key=' + this.key + params + token,
			dataType: 'json',

			success: function(data) {
				$('#sync img').attr('src', '../img/sync.png');

				if (typeof successCallback === 'function') {
					successCallback(data);
				}
			},

			error: function() {
				$('#sync img').attr('src', '../img/sync.png');

				if (typeof errorCallback === 'function') {
					return errorCallback();
				}
			}
		});
	}
};