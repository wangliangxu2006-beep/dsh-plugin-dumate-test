from flask import Blueprint, Flask, jsonify

app = Flask(__name__)
bp = Blueprint('orders', __name__, url_prefix='/api')


@bp.route('/orders', methods=['GET', 'POST'])
def orders():
    return jsonify([])


@bp.route('/orders/<int:id>', methods=['PUT', 'DELETE'])
def order_detail(id):
    return jsonify({})


@app.route('/health')
def health():
    return 'ok'
